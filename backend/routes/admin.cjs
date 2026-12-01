const express = require("express");
const pool = require("../config/db.cjs");
const { requireAdmin } = require("../middleware/authMiddleware.cjs");

const router = express.Router();

const VALID_CATEGORIES = new Set([
  "Study area",
  "Computer lab",
  "Printer",
  "Cafeteria"
]);

// Enforce authentication + database is_admin on all /api/admin routes
router.use("/api/admin", requireAdmin);

function parseTagsString(rawTags) {
  if (Array.isArray(rawTags)) {
    return rawTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof rawTags === "string") {
    return rawTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function normalizeTagsColumn(rawTags) {
  const list = parseTagsString(rawTags);
  if (!list.length) return null;
  return list.join(", ").slice(0, 255);
}

function normalizeNullableNumber(val) {
  if (val === "" || val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : NaN;
}

function normalizeNullableString(val, maxLen) {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  return str.slice(0, maxLen);
}

function normalizeTime(val) {
  if (val === "" || val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  if (/^\d{2}:\d{2}$/.test(str)) return `${str}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(str)) return str;
  return "__INVALID__";
}

function mapResourceRow(row) {
  return {
    id: row.id,
    name: row.name,
    building: row.building,
    category: row.category,
    tags: parseTagsString(row.tags),
    openingHour: row.opening_hour ?? null,
    closingHour: row.closing_hour ?? null,
    maxCapacity: row.max_capacity ?? null,
    currentCondition: row.current_condition ?? null,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    isActive: Boolean(row.is_active)
  };
}

function mapReportRow(row) {
  return {
    id: row.id,
    resourceId: row.resourceId,
    condition: row.conditionName || "Unspecified",
    comment: row.comment || "",
    author: row.author,
    createdAt: row.createdAt,
    confirms: Number(row.confirms || 0),
    disputes: Number(row.disputes || 0),
    moderated: Boolean(row.moderated)
  };
}

// GET /api/admin/workspace — loads resources and reports (with vote counts) for admin dashboard
router.get("/api/admin/workspace", async (req, res) => {
  try {
    const [resourceRows] = await pool.execute(
      `SELECT
         id,
         name,
         building,
         category,
         tags,
         opening_hour,
         closing_hour,
         max_capacity,
         current_condition,
         latitude,
         longitude,
         is_active
       FROM resources
       ORDER BY id ASC`
    );

    const [reportRows] = await pool.execute(
      `SELECT
         r.id,
         r.resource_id AS resourceId,
         r.reported_condition AS conditionName,
         r.comment,
         r.is_moderated AS moderated,
         r.created_at AS createdAt,
         COALESCE(CONCAT(u.first_name, ' ', u.last_name), u.email, 'Student') AS author,
         COALESCE(SUM(CASE WHEN v.vote_type = 'confirm' THEN 1 ELSE 0 END), 0) AS confirms,
         COALESCE(SUM(CASE WHEN v.vote_type = 'dispute' THEN 1 ELSE 0 END), 0) AS disputes
       FROM reports r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN votes v ON v.report_id = r.id
       GROUP BY
         r.id,
         r.resource_id,
         r.reported_condition,
         r.comment,
         r.is_moderated,
         r.created_at,
         u.first_name,
         u.last_name,
         u.email
       ORDER BY r.created_at DESC, r.id DESC`
    );

    return res.status(200).json({
      resources: resourceRows.map(mapResourceRow),
      reports: reportRows.map(mapReportRow)
    });
  } catch (err) {
    console.error("Admin workspace load error:", err);
    return res.status(500).json({ message: "Failed to load admin workspace." });
  }
});

// POST /api/admin/resources — add a new resource
router.post("/api/admin/resources", async (req, res) => {
  try {
    const name = normalizeNullableString(req.body.name, 150);
    const building = normalizeNullableString(req.body.building, 120);
    const category = normalizeNullableString(req.body.category, 80);

    if (!name || !building || !category) {
      return res.status(400).json({ message: "Name, building, and category are required." });
    }
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ message: "Invalid resource category." });
    }

    const tagsValue = normalizeTagsColumn(req.body.tags);
    const openingHour = normalizeTime(req.body.openingHour);
    const closingHour = normalizeTime(req.body.closingHour);
    const maxCapacity = normalizeNullableNumber(req.body.maxCapacity);
    const currentCondition = normalizeNullableString(req.body.currentCondition, 50);
    const latitude = normalizeNullableNumber(req.body.latitude);
    const longitude = normalizeNullableNumber(req.body.longitude);
    const isActive = [true, 1, "1", "true"].includes(req.body.isActive) ? 1 : 0;

    if (
      openingHour === "__INVALID__" ||
      closingHour === "__INVALID__" ||
      Number.isNaN(maxCapacity) ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude)
    ) {
      return res.status(400).json({ message: "Invalid time or numeric fields provided." });
    }

    const [result] = await pool.execute(
      `INSERT INTO resources
         (name, building, category, tags, opening_hour, closing_hour, max_capacity, current_condition, latitude, longitude, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name,
        building,
        category,
        tagsValue,
        openingHour,
        closingHour,
        maxCapacity,
        currentCondition,
        latitude,
        longitude,
        isActive,
        req.currentUser.id
      ]
    );

    const [rows] = await pool.execute(
      `SELECT
         id, name, building, category, tags, opening_hour, closing_hour,
         max_capacity, current_condition, latitude, longitude, is_active
       FROM resources
       WHERE id = ?
       LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      resource: mapResourceRow(rows[0])
    });
  } catch (err) {
    console.error("Create resource error:", err);
    return res.status(500).json({ message: "Failed to create resource." });
  }
});

// PUT /api/admin/resources/:id — edit an existing resource
router.put("/api/admin/resources/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid resource ID." });
    }

    const name = normalizeNullableString(req.body.name, 150);
    const building = normalizeNullableString(req.body.building, 120);
    const category = normalizeNullableString(req.body.category, 80);

    if (!name || !building || !category) {
      return res.status(400).json({ message: "Name, building, and category are required." });
    }
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ message: "Invalid resource category." });
    }

    const tagsValue = normalizeTagsColumn(req.body.tags);
    const openingHour = normalizeTime(req.body.openingHour);
    const closingHour = normalizeTime(req.body.closingHour);
    const maxCapacity = normalizeNullableNumber(req.body.maxCapacity);
    const currentCondition = normalizeNullableString(req.body.currentCondition, 50);
    const latitude = normalizeNullableNumber(req.body.latitude);
    const longitude = normalizeNullableNumber(req.body.longitude);
    const isActive = [true, 1, "1", "true"].includes(req.body.isActive) ? 1 : 0;

    if (
      openingHour === "__INVALID__" ||
      closingHour === "__INVALID__" ||
      Number.isNaN(maxCapacity) ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude)
    ) {
      return res.status(400).json({ message: "Invalid time or numeric fields provided." });
    }

    const [result] = await pool.execute(
      `UPDATE resources
       SET name = ?,
           building = ?,
           category = ?,
           tags = ?,
           opening_hour = ?,
           closing_hour = ?,
           max_capacity = ?,
           current_condition = ?,
           latitude = ?,
           longitude = ?,
           is_active = ?
       WHERE id = ?`,
      [
        name,
        building,
        category,
        tagsValue,
        openingHour,
        closingHour,
        maxCapacity,
        currentCondition,
        latitude,
        longitude,
        isActive,
        id
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Resource not found." });
    }

    const [rows] = await pool.execute(
      `SELECT
         id, name, building, category, tags, opening_hour, closing_hour,
         max_capacity, current_condition, latitude, longitude, is_active
       FROM resources
       WHERE id = ?
       LIMIT 1`,
      [id]
    );

    return res.status(200).json({
      resource: mapResourceRow(rows[0])
    });
  } catch (err) {
    console.error("Update resource error:", err);
    return res.status(500).json({ message: "Failed to update resource." });
  }
});

// DELETE /api/admin/resources/:id — permanently delete a resource
router.delete("/api/admin/resources/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid resource ID." });
    }

    const [result] = await pool.execute(
      `DELETE FROM resources WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Resource not found." });
    }

    return res.status(200).json({ deletedId: id });
  } catch (err) {
    console.error("Delete resource error:", err);
    return res.status(500).json({ message: "Failed to delete resource." });
  }
});

// PATCH /api/admin/resources/:id/status — activate or deactivate a resource
router.patch("/api/admin/resources/:id/status", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid resource ID." });
    }

    const isActive = [true, 1, "1", "true"].includes(req.body.isActive) ? 1 : 0;

    const [result] = await pool.execute(
      `UPDATE resources SET is_active = ? WHERE id = ?`,
      [isActive, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Resource not found." });
    }

    const [rows] = await pool.execute(
      `SELECT
         id, name, building, category, tags, opening_hour, closing_hour,
         max_capacity, current_condition, latitude, longitude, is_active
       FROM resources
       WHERE id = ?
       LIMIT 1`,
      [id]
    );

    return res.status(200).json({
      resource: mapResourceRow(rows[0])
    });
  } catch (err) {
    console.error("Update resource status error:", err);
    return res.status(500).json({ message: "Failed to update resource status." });
  }
});

// PATCH /api/admin/reports/:id/moderation — update report is_moderated flag
router.patch("/api/admin/reports/:id/moderation", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid report ID." });
    }

    const moderated = [true, 1, "1", "true"].includes(req.body.moderated) ? 1 : 0;

    const [result] = await pool.execute(
      `UPDATE reports SET is_moderated = ? WHERE id = ?`,
      [moderated, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Report not found." });
    }

    const [rows] = await pool.execute(
      `SELECT
         r.id,
         r.resource_id AS resourceId,
         r.reported_condition AS conditionName,
         r.comment,
         r.is_moderated AS moderated,
         r.created_at AS createdAt,
         COALESCE(CONCAT(u.first_name, ' ', u.last_name), u.email, 'Student') AS author,
         COALESCE(SUM(CASE WHEN v.vote_type = 'confirm' THEN 1 ELSE 0 END), 0) AS confirms,
         COALESCE(SUM(CASE WHEN v.vote_type = 'dispute' THEN 1 ELSE 0 END), 0) AS disputes
       FROM reports r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN votes v ON v.report_id = r.id
       WHERE r.id = ?
       GROUP BY
         r.id,
         r.resource_id,
         r.reported_condition,
         r.comment,
         r.is_moderated,
         r.created_at,
         u.first_name,
         u.last_name,
         u.email
       LIMIT 1`,
      [id]
    );

    return res.status(200).json({
      report: mapReportRow(rows[0])
    });
  } catch (err) {
    console.error("Moderate report error:", err);
    return res.status(500).json({ message: "Failed to update report moderation." });
  }
});

module.exports = router;