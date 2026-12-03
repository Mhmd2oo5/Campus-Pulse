const express = require("express");
const service = require("../services/statusService.cjs");
const voteService = require("../services/voteService.cjs");
const { requireLogin } = require("../middleware/sessionUser.cjs");
const { parseId, handle, noStore, ApiError } = require("./http.cjs");

const router = express.Router();
router.use(express.json({ limit: "10kb" }));

async function loadVotableReport(reportId, userId) {
  const report = await service.getReportById(reportId, userId);
  // Moderated reports are hidden from the public, so they cannot be voted on.
  if (!report || report.isModerated) throw new ApiError(404, "REPORT_NOT_FOUND", "Report not found.");
  return report;
}

async function buildResponse(report, userId) {
  const fresh = await service.getReportById(report.id, userId);
  const status = await service.getResourceStatus(report.resourceId);
  return {
    reportId: fresh.id,
    myVote: fresh.myVote,
    confirmCount: fresh.confirmCount,
    disputeCount: fresh.disputeCount,
    influence: fresh.influence,
    resourceId: fresh.resourceId,
    resourceStatus: status
  };
}

// Confirm or dispute a report. Calling it again with the other value CHANGES the
// vote (the votes table has UNIQUE(report_id, user_id), so there is only ever one).
router.put("/reports/:id/vote", requireLogin, handle(async (req, res) => {
  noStore(res);
  const id = parseId(req.params.id);
  if (!id) throw new ApiError(400, "INVALID_ID", "Invalid report id.");
  const voteType = req.body && req.body.vote;
  if (voteType !== "confirm" && voteType !== "dispute") {
    throw new ApiError(400, "INVALID_VOTE", "Vote must be \"confirm\" or \"dispute\".");
  }
  const report = await loadVotableReport(id, req.user.id);
  if (report.isMine) {
    throw new ApiError(403, "SELF_VOTE_NOT_ALLOWED", "You cannot confirm or dispute your own report.");
  }
  const result = await voteService.upsertVote({ reportId: id, userId: req.user.id, voteType });
  if (result.error === "SELF_VOTE_NOT_ALLOWED") {
    throw new ApiError(403, "SELF_VOTE_NOT_ALLOWED", "You cannot confirm or dispute your own report.");
  }
  if (result.error) throw new ApiError(404, "REPORT_NOT_FOUND", "Report not found.");
  res.json(await buildResponse(report, req.user.id));
}));

// Remove your vote.
router.delete("/reports/:id/vote", requireLogin, handle(async (req, res) => {
  noStore(res);
  const id = parseId(req.params.id);
  if (!id) throw new ApiError(400, "INVALID_ID", "Invalid report id.");
  const report = await loadVotableReport(id, req.user.id);
  await voteService.removeVote(id, req.user.id);
  res.json(await buildResponse(report, req.user.id));
}));

module.exports = router;
