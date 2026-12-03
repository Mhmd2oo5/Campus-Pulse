const test = require("node:test");
const assert = require("node:assert/strict");
const m = require("../services/statusModel.cjs");

test("a 5-minute-old Quiet report outweighs an 80-minute-old Crowded report", () => {
  const status = m.computeStatus("Study area", [
    { condition: "Quiet", ageMinutes: 5 },
    { condition: "Crowded", ageMinutes: 80 }
  ]);
  assert.equal(status.status, "Favorable");
  assert.equal(status.estimatedCondition, "Quiet");
  assert.equal(status.activeReportCount, 2);
});

test("newer conflicting report wins in the other direction too", () => {
  const status = m.computeStatus("Study area", [
    { condition: "Quiet", ageMinutes: 90 },
    { condition: "Crowded", ageMinutes: 3 }
  ]);
  assert.equal(status.status, "Unfavorable");
  assert.equal(status.estimatedCondition, "Crowded");
});

test("a report older than 120 minutes is excluded; no active reports means Unknown", () => {
  const status = m.computeStatus("Study area", [{ condition: "Quiet", ageMinutes: 121 }]);
  assert.equal(status.status, "Unknown");
  assert.equal(status.estimatedCondition, null);
  assert.equal(status.score, null);
  assert.equal(status.activeReportCount, 0);
  assert.equal(m.computeStatus("Printer", []).status, "Unknown");
});

test("the 120 minute boundary: 120 still counts, 121 does not", () => {
  assert.equal(m.isActiveAge(120), true);
  assert.equal(m.isActiveAge(120.5), false);
  assert.equal(m.isActiveAge(121), false);
});

test("Unknown is never favorable", () => {
  assert.notEqual(m.computeStatus("Cafeteria", []).status, "Favorable");
});

test("moderated reports never count", () => {
  const status = m.computeStatus("Printer", [{ condition: "Working", ageMinutes: 2, isModerated: true }]);
  assert.equal(status.status, "Unknown");
});

test("disputes lower a report's influence and confirmations raise it", () => {
  const neutral = m.voteMultiplier(0, 0);
  assert.equal(neutral, 1);
  assert.ok(m.voteMultiplier(5, 0) > neutral);
  assert.ok(m.voteMultiplier(0, 5) < neutral);
  assert.ok(m.voteMultiplier(0, 50) > 0, "a disputed report is down-weighted, never zeroed");
});

test("community votes move the estimate toward the validated report", () => {
  const reports = votes => [
    { condition: "Quiet", ageMinutes: 20, ...votes.quiet },
    { condition: "Crowded", ageMinutes: 10, ...votes.crowded }
  ];
  const none = m.computeStatus("Study area", reports({}));
  const quietConfirmed = m.computeStatus("Study area", reports({
    quiet: { confirmCount: 8, disputeCount: 0 }, crowded: { confirmCount: 0, disputeCount: 8 }
  }));
  const crowdedConfirmed = m.computeStatus("Study area", reports({
    quiet: { confirmCount: 0, disputeCount: 8 }, crowded: { confirmCount: 8, disputeCount: 0 }
  }));
  assert.ok(quietConfirmed.score > none.score, "confirming Quiet / disputing Crowded raises the score");
  assert.ok(crowdedConfirmed.score < none.score, "confirming Crowded / disputing Quiet lowers the score");
});

test("conditions are resource-specific", () => {
  assert.ok(m.findCondition("Cafeteria", "Short wait"));
  assert.equal(m.findCondition("Cafeteria", "Working"), null);
  assert.equal(m.findCondition("Printer", "Quiet"), null);
  assert.equal(m.findCondition("Study area", "quiet"), null, "matching is exact");
  assert.equal(m.findCondition("Study area", 42), null);
  assert.equal(m.findCondition("Nope", "Quiet"), null);
  assert.deepEqual(m.getConditionOptions("Cafeteria").map(o => o.value), ["Short wait", "Moderate wait", "Long wait"]);
});

test("comments: optional, trimmed, length limited, control characters removed", () => {
  assert.deepEqual(m.normalizeComment(undefined), { ok: true, value: null });
  assert.deepEqual(m.normalizeComment("   "), { ok: true, value: null });
  assert.equal(m.normalizeComment("  line is moving  ").value, "line is moving");
  assert.equal(m.normalizeComment("a\u0000b").value, "ab");
  assert.equal(m.normalizeComment("x".repeat(301)).ok, false);
  assert.equal(m.normalizeComment("x".repeat(300)).ok, true);
  assert.equal(m.normalizeComment(123).ok, false);
});

test("influence labels follow age", () => {
  assert.equal(m.describeReport({ ageMinutes: 5 }).influence, "Strong");
  assert.equal(m.describeReport({ ageMinutes: 80 }).influence, "Lower");
  assert.equal(m.describeReport({ ageMinutes: 121 }).influence, "Expired");
});

test("an unknown report condition for the category is ignored by the estimate", () => {
  const status = m.computeStatus("Study area", [{ condition: "Working", ageMinutes: 1 }]);
  assert.equal(status.status, "Unknown");
});

test("exact ties resolve to the more cautious condition", () => {
  // Weighted score exactly between Moderate (0.5) and Quiet (1.0) must not become Favorable.
  const status = m.computeStatus("Study area", [
    { condition: "Quiet", ageMinutes: 0, confirmCount: 0, disputeCount: 0 },
    { condition: "Moderate", ageMinutes: 0 }
  ]);
  assert.equal(status.score, 75);
  assert.equal(status.status, "Moderate");
});
