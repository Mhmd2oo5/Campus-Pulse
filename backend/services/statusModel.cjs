// Pure status model for Campus Pulse (Member 2: freshness, conflicts, votes).
// No database access here, so every rule can be unit-tested and reused by the
// recommendation engine (Member 3) without side effects.

const EXPIRY_MINUTES = 120; // reports stop counting after this many minutes
const DUPLICATE_WINDOW_MINUTES = 10; // one report per user per resource in this window
const HALF_LIFE_MINUTES = 30; // a report's influence halves every 30 minutes
const COMMENT_MAX_LENGTH = 300;

// Resource-specific conditions. `score` is how favorable the condition is
// (1 = favorable, 0.5 = moderate, 0 = unfavorable). The keys match the
// resources.category ENUM in backend/sql/schema.sql.
const CATEGORY_CONDITIONS = {
  "Study area": [
    { value: "Quiet", score: 1 },
    { value: "Moderate", score: 0.5 },
    { value: "Crowded", score: 0 }
  ],
  "Computer lab": [
    { value: "Many computers free", score: 1 },
    { value: "Some computers free", score: 0.5 },
    { value: "Full", score: 0 }
  ],
  Printer: [
    { value: "Working", score: 1 },
    { value: "Low paper or toner", score: 0.5 },
    { value: "Out of order", score: 0 }
  ],
  Cafeteria: [
    { value: "Short wait", score: 1 },
    { value: "Moderate wait", score: 0.5 },
    { value: "Long wait", score: 0 }
  ]
};

const STATUS_BY_SCORE = { 1: "Favorable", 0.5: "Moderate", 0: "Unfavorable" };

function getConditionOptions(category) {
  return (CATEGORY_CONDITIONS[category] || []).map(option => ({ ...option }));
}

// Returns the matching option or null. Matching is exact (after trimming), so
// "Quiet" is valid for a study area but "Working" is not.
function findCondition(category, value) {
  if (typeof value !== "string") return null;
  const wanted = value.trim();
  return (CATEGORY_CONDITIONS[category] || []).find(option => option.value === wanted) || null;
}

// Returns { ok, value, error }. Comments are optional, plain text, max 300 chars.
// Control characters are stripped; HTML is NOT altered here because the client
// renders comments with textContent (never innerHTML).
function normalizeComment(comment) {
  if (comment === undefined || comment === null) return { ok: true, value: null };
  if (typeof comment !== "string") return { ok: false, error: "Comment must be text." };
  // eslint-disable-next-line no-control-regex
  const cleaned = comment.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (cleaned.length > COMMENT_MAX_LENGTH) {
    return { ok: false, error: `Comment must be ${COMMENT_MAX_LENGTH} characters or fewer.` };
  }
  return { ok: true, value: cleaned === "" ? null : cleaned };
}

function isActiveAge(ageMinutes) {
  return Number.isFinite(ageMinutes) && ageMinutes >= 0 && ageMinutes <= EXPIRY_MINUTES;
}

// Newer reports count more: 1.0 when brand new, 0.5 at 30 min, 0.25 at 60 min.
// Expired reports have weight 0.
function ageWeight(ageMinutes) {
  if (!isActiveAge(ageMinutes)) return 0;
  return Math.pow(0.5, ageMinutes / HALF_LIFE_MINUTES);
}

// Community validation. Laplace-smoothed share of confirmations, so a report
// with no votes is neutral (multiplier 1.0), many confirms push it toward 1.5
// and many disputes toward 0.5. A disputed report is down-weighted, never zeroed.
function voteMultiplier(confirmCount = 0, disputeCount = 0) {
  const confirms = Math.max(0, Number(confirmCount) || 0);
  const disputes = Math.max(0, Number(disputeCount) || 0);
  const credibility = (confirms + 1) / (confirms + disputes + 2);
  return 0.5 + credibility;
}

function influenceLabel({ active, weight }) {
  if (!active) return "Expired";
  if (weight >= 0.6) return "Strong";
  if (weight >= 0.25) return "Moderate";
  return "Lower";
}

// Describes how much one report counts right now. Moderated reports never count.
function describeReport(report) {
  const ageMinutes = Number(report.ageMinutes);
  const active = !report.isModerated && isActiveAge(ageMinutes);
  const recency = active ? ageWeight(ageMinutes) : 0;
  const votes = voteMultiplier(report.confirmCount, report.disputeCount);
  const weight = active ? recency * votes : 0;
  return {
    active,
    ageWeight: recency,
    voteMultiplier: votes,
    weight,
    influence: influenceLabel({ active, weight })
  };
}

function confidenceFromWeight(totalWeight) {
  if (totalWeight <= 0) return "None";
  if (totalWeight < 0.5) return "Low";
  if (totalWeight < 1.5) return "Medium";
  return "High";
}

// reports: [{ condition, ageMinutes, confirmCount, disputeCount, isModerated }]
// Returns the estimated status for a resource of the given category.
function computeStatus(category, reports = []) {
  const options = CATEGORY_CONDITIONS[category] || [];
  const counted = [];
  for (const report of reports) {
    const option = options.find(item => item.value === report.condition);
    const detail = describeReport(report);
    if (!option || !detail.active || detail.weight <= 0) continue;
    counted.push({ option, weight: detail.weight, ageMinutes: Number(report.ageMinutes) });
  }

  if (counted.length === 0) {
    return {
      status: "Unknown",
      estimatedCondition: null,
      score: null,
      confidence: "None",
      activeReportCount: 0,
      latestReportMinutesAgo: null,
      breakdown: []
    };
  }

  const totalWeight = counted.reduce((sum, item) => sum + item.weight, 0);
  const weightedScore = counted.reduce((sum, item) => sum + item.weight * item.option.score, 0) / totalWeight;

  // Snap the weighted score to the closest condition so the label, the
  // Favorable/Moderate/Unfavorable bucket and the score always agree.
  // Exact ties resolve to the more cautious (lower) condition, so a status is
  // only Favorable when the evidence clearly says so.
  const distance = option => Math.round(Math.abs(option.score - weightedScore) * 1e9);
  const nearest = options.reduce((best, option) =>
    distance(option) < distance(best) || (distance(option) === distance(best) && option.score < best.score)
      ? option
      : best
  );

  const byCondition = new Map(options.map(option => [option.value, 0]));
  for (const item of counted) {
    byCondition.set(item.option.value, byCondition.get(item.option.value) + item.weight);
  }

  return {
    status: STATUS_BY_SCORE[nearest.score],
    estimatedCondition: nearest.value,
    score: Math.round(weightedScore * 100),
    confidence: confidenceFromWeight(totalWeight),
    activeReportCount: counted.length,
    latestReportMinutesAgo: Math.floor(Math.min(...counted.map(item => item.ageMinutes))),
    breakdown: options.map(option => ({
      condition: option.value,
      weightShare: Math.round((byCondition.get(option.value) / totalWeight) * 100)
    }))
  };
}

// Bucket for a single raw condition (used for dashboard report percentages).
function bucketForCondition(category, condition) {
  const option = findCondition(category, condition);
  return option ? STATUS_BY_SCORE[option.score] : null;
}

module.exports = {
  EXPIRY_MINUTES,
  DUPLICATE_WINDOW_MINUTES,
  HALF_LIFE_MINUTES,
  COMMENT_MAX_LENGTH,
  CATEGORY_CONDITIONS,
  getConditionOptions,
  findCondition,
  normalizeComment,
  isActiveAge,
  ageWeight,
  voteMultiplier,
  describeReport,
  computeStatus,
  bucketForCondition
};
