// Database-backed reporting logic (Member 2): report history, estimated status,
// report creation with the 10-minute rule, and dashboard aggregates.
//
// Timing note: every age is computed INSIDE MySQL with
// TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP). Both values use the same
// session time zone, so results are correct whatever time zone the MySQL server
// or Node process uses. (Comparing against UTC_TIMESTAMP() breaks when the DB
// time zone is not UTC.)

const pool = require("../config/db.cjs");
const model = require("./statusModel.cjs");

class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// Votes are counted with sub-selects so there is one row per report.
const REPORT_COLUMNS = `
  r.id,
  r.resource_id,
  r.user_id,
  r.reported_condition,
  r.comment,
  r.is_moderated,
  UNIX_TIMESTAMP(r.created_at) * 1000 AS created_ms,
  TIMESTAMPDIFF(SECOND, r.created_at, CURRENT_TIMESTAMP) AS age_seconds,
  u.first_name,
  u.last_name,
  (SELECT COUNT(*) FROM votes v WHERE v.report_id = r.id AND v.vote_type = 'confirm') AS confirm_count,
  (SELECT COUNT(*) FROM votes v WHERE v.report_id = r.id AND v.vote_type = 'dispute') AS dispute_count
`;

function displayName(row) {
  const first = String(row.first_name || "Student").trim() || "Student";
  const last = String(row.last_name || "").trim();
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
}

// Converts a SQL row into the shape the status model and the API use.
function mapReport(row, viewerId = null, myVote = null) {
  const ageSeconds = Math.max(0, Number(row.age_seconds));
  const ageMinutes = ageSeconds / 60;
  const mapped = {
    id: Number(row.id),
    resourceId: Number(row.resource_id),
    condition: row.reported_condition,
    comment: row.comment,
    isModerated: Boolean(row.is_moderated),
    createdAt: new Date(Number(row.created_ms)).toISOString(),
    ageMinutes,
    ageSeconds,
    author: displayName(row),
    isMine: viewerId !== null && Number(row.user_id) === Number(viewerId),
    confirmCount: Number(row.confirm_count),
    disputeCount: Number(row.dispute_count),
    myVote: myVote || null
  };
  const detail = model.describeReport(mapped);
  return {
    ...mapped,
    isActive: detail.active,
    influence: detail.influence,
    influenceWeight: Math.round(detail.weight * 100) / 100
  };
}

// ---------- RESOURCES ----------

async function getResourceBasics(resourceId) {
  const [rows] = await pool.execute(
    "SELECT id, name, building, category, is_active FROM resources WHERE id = ? LIMIT 1",
    [resourceId]
  );
  if (!rows[0]) return null;
  return {
    id: Number(rows[0].id),
    name: rows[0].name,
    building: rows[0].building,
    category: rows[0].category,
    isActive: Boolean(rows[0].is_active)
  };
}

// ---------- REPORTS ----------

// History for one resource, newest first. Expired reports stay in the history
// (isActive = false); moderated reports are hidden from the public.
async function getReportsForResource(resourceId, { viewerId = null, limit = 50 } = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const [rows] = await pool.execute(
    `SELECT ${REPORT_COLUMNS},
       (SELECT v.vote_type FROM votes v WHERE v.report_id = r.id AND v.user_id = ?) AS my_vote
     FROM reports r
     INNER JOIN users u ON u.id = r.user_id
     WHERE r.resource_id = ? AND r.is_moderated = FALSE
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ${safeLimit}`,
    [viewerId ?? 0, resourceId]
  );
  return rows.map(row => mapReport(row, viewerId, row.my_vote));
}

async function getResourceStatus(resourceId, category = null) {
  let cat = category;
  if (!cat) {
    const resource = await getResourceBasics(resourceId);
    if (!resource) return null;
    cat = resource.category;
  }
  const [rows] = await pool.execute(
    `SELECT ${REPORT_COLUMNS}
     FROM reports r
     INNER JOIN users u ON u.id = r.user_id
     WHERE r.resource_id = ?
       AND r.is_moderated = FALSE
       AND r.created_at >= (CURRENT_TIMESTAMP - INTERVAL ${model.EXPIRY_MINUTES} MINUTE)`,
    [resourceId]
  );
  return model.computeStatus(cat, rows.map(row => mapReport(row)));
}

// Active (non-expired, non-moderated) reports for every active resource,
// grouped by resource id. One query, used by the directory, dashboard and
// the recommendation engine.
async function getActiveReportsGrouped() {
  const [rows] = await pool.execute(
    `SELECT ${REPORT_COLUMNS}
     FROM reports r
     INNER JOIN users u ON u.id = r.user_id
     INNER JOIN resources res ON res.id = r.resource_id AND res.is_active = TRUE
     WHERE r.is_moderated = FALSE
       AND r.created_at >= (CURRENT_TIMESTAMP - INTERVAL ${model.EXPIRY_MINUTES} MINUTE)`
  );
  const grouped = new Map();
  for (const row of rows) {
    const report = mapReport(row);
    if (!grouped.has(report.resourceId)) grouped.set(report.resourceId, []);
    grouped.get(report.resourceId).push(report);
  }
  return grouped;
}

// Status of every ACTIVE resource: [{ resourceId, name, building, category, ...status }]
async function getAllResourceStatuses() {
  const [resources] = await pool.execute(
    "SELECT id, name, building, category FROM resources WHERE is_active = TRUE ORDER BY name ASC"
  );
  const grouped = await getActiveReportsGrouped();
  return resources.map(resource => ({
    resourceId: Number(resource.id),
    name: resource.name,
    building: resource.building,
    category: resource.category,
    ...model.computeStatus(resource.category, grouped.get(Number(resource.id)) || [])
  }));
}

// Creates a report. The resource row is locked for the duration of the
// transaction so two simultaneous requests from the same user cannot both pass
// the 10-minute duplicate check.
async function createReportForUser({ resourceId, userId, condition, comment }) {
  const commentResult = model.normalizeComment(comment);
  if (!commentResult.ok) {
    throw new ApiError(400, "INVALID_COMMENT", commentResult.error);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [resourceRows] = await connection.execute(
      "SELECT id, category, is_active FROM resources WHERE id = ? FOR UPDATE",
      [resourceId]
    );
    const resource = resourceRows[0];
    if (!resource) throw new ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
    if (!resource.is_active) {
      throw new ApiError(409, "RESOURCE_INACTIVE", "This resource is inactive and cannot receive reports.");
    }

    const option = model.findCondition(resource.category, condition);
    if (!option) {
      const allowed = model.getConditionOptions(resource.category).map(item => item.value);
      throw new ApiError(
        400,
        "INVALID_CONDITION",
        `Invalid condition for a ${resource.category.toLowerCase()}. Choose one of: ${allowed.join(", ")}.`,
        { allowedConditions: allowed }
      );
    }

    // Counts every report by this user, including moderated ones, so moderation
    // cannot be used to bypass the rule.
    const [recentRows] = await connection.execute(
      `SELECT TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP) AS age_seconds
       FROM reports
       WHERE user_id = ? AND resource_id = ?
         AND created_at >= (CURRENT_TIMESTAMP - INTERVAL ${model.DUPLICATE_WINDOW_MINUTES} MINUTE)
       ORDER BY created_at DESC LIMIT 1`,
      [userId, resourceId]
    );
    if (recentRows[0]) {
      const retryAfterSeconds = Math.max(1, model.DUPLICATE_WINDOW_MINUTES * 60 - Number(recentRows[0].age_seconds));
      throw new ApiError(
        429,
        "DUPLICATE_REPORT",
        `You already reported this resource recently. You can report it again in ${Math.ceil(retryAfterSeconds / 60)} minute(s).`,
        { retryAfterSeconds }
      );
    }

    const [result] = await connection.execute(
      "INSERT INTO reports (resource_id, user_id, reported_condition, comment, is_moderated) VALUES (?, ?, ?, ?, FALSE)",
      [resourceId, userId, option.value, commentResult.value]
    );
    await connection.commit();
    return Number(result.insertId);
  } catch (error) {
    try { await connection.rollback(); } catch { /* connection already closed */ }
    throw error;
  } finally {
    connection.release();
  }
}

async function getReportById(reportId, viewerId = null) {
  const [rows] = await pool.execute(
    `SELECT ${REPORT_COLUMNS},
       (SELECT v.vote_type FROM votes v WHERE v.report_id = r.id AND v.user_id = ?) AS my_vote
     FROM reports r
     INNER JOIN users u ON u.id = r.user_id
     WHERE r.id = ? LIMIT 1`,
    [viewerId ?? 0, reportId]
  );
  return rows[0] ? mapReport(rows[0], viewerId, rows[0].my_vote) : null;
}

// ---------- DASHBOARD ----------

const CATEGORY_ORDER = ["Study area", "Computer lab", "Printer", "Cafeteria"];

async function getDashboardData() {
  const statuses = await getAllResourceStatuses();
  const grouped = await getActiveReportsGrouped();
  const categoryByResource = new Map(statuses.map(item => [item.resourceId, item.category]));

  let activeReportCount = 0;
  const conditionCounts = { Favorable: 0, Moderate: 0, Unfavorable: 0 };
  for (const [resourceId, reports] of grouped) {
    const category = categoryByResource.get(resourceId);
    for (const report of reports) {
      activeReportCount += 1;
      const bucket = model.bucketForCondition(category, report.condition);
      if (bucket) conditionCounts[bucket] += 1;
    }
  }

  const percent = count => (activeReportCount === 0 ? 0 : Math.round((count / activeReportCount) * 100));
  const statusCounts = { Favorable: 0, Moderate: 0, Unfavorable: 0, Unknown: 0 };
  const byCategory = CATEGORY_ORDER.map(category => ({
    category, resources: 0, Favorable: 0, Moderate: 0, Unfavorable: 0, Unknown: 0
  }));
  for (const item of statuses) {
    statusCounts[item.status] += 1;
    const row = byCategory.find(entry => entry.category === item.category);
    if (row) { row.resources += 1; row[item.status] += 1; }
  }

  const summarize = item => ({
    resourceId: item.resourceId,
    name: item.name,
    building: item.building,
    category: item.category,
    estimatedCondition: item.estimatedCondition,
    score: item.score,
    confidence: item.confidence,
    activeReportCount: item.activeReportCount,
    latestReportMinutesAgo: item.latestReportMinutesAgo
  });
  const ranked = status => statuses
    .filter(item => item.status === status)
    .sort((a, b) => status === "Favorable" ? b.score - a.score : a.score - b.score)
    .map(summarize);

  const [latestRows] = await pool.execute(
    `SELECT r.id, r.reported_condition, r.comment,
            TIMESTAMPDIFF(SECOND, r.created_at, CURRENT_TIMESTAMP) AS age_seconds,
            res.id AS resource_id, res.name AS resource_name
     FROM reports r
     INNER JOIN resources res ON res.id = r.resource_id AND res.is_active = TRUE
     WHERE r.is_moderated = FALSE
       AND r.created_at >= (CURRENT_TIMESTAMP - INTERVAL ${model.EXPIRY_MINUTES} MINUTE)
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT 5`
  );

  return {
    generatedAt: new Date().toISOString(),
    expiryMinutes: model.EXPIRY_MINUTES,
    activeResourceCount: statuses.length,
    activeReportCount,
    resourcesWithRecentReports: statuses.filter(item => item.activeReportCount > 0).length,
    statusCounts,
    conditionBreakdown: ["Favorable", "Moderate", "Unfavorable"].map(label => ({
      label, count: conditionCounts[label], percent: percent(conditionCounts[label])
    })),
    byCategory,
    favorableResources: ranked("Favorable").slice(0, 6),
    unfavorableResources: ranked("Unfavorable").slice(0, 6),
    latestReports: latestRows.map(row => ({
      id: Number(row.id),
      resourceId: Number(row.resource_id),
      resourceName: row.resource_name,
      condition: row.reported_condition,
      comment: row.comment,
      ageMinutes: Math.floor(Math.max(0, Number(row.age_seconds)) / 60)
    }))
  };
}

module.exports = {
  ApiError,
  getResourceBasics,
  getReportsForResource,
  getReportById,
  getResourceStatus,
  getAllResourceStatuses,
  getActiveReportsGrouped,
  createReportForUser,
  getDashboardData
};
