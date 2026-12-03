const express = require("express");
const model = require("../services/statusModel.cjs");
const service = require("../services/statusService.cjs");
const { getSessionUser, requireLogin } = require("../middleware/sessionUser.cjs");
const { parseId, handle, noStore, ApiError } = require("./http.cjs");

const router = express.Router();
router.use(express.json({ limit: "10kb" }));

// Condition choices for a category (study area, computer lab, printer, cafeteria).
router.get("/report-options", (req, res) => {
  const category = String(req.query.category || "");
  const options = model.getConditionOptions(category);
  if (options.length === 0) {
    return res.status(400).json({ error: "Unknown category.", code: "INVALID_CATEGORY" });
  }
  return res.json({ category, options: options.map(option => option.value) });
});

// Estimated status of every active resource (for directory badges, map, recommendations).
router.get("/status", handle(async (req, res) => {
  noStore(res);
  res.json({ expiryMinutes: model.EXPIRY_MINUTES, resources: await service.getAllResourceStatuses() });
}));

router.get("/resources/:id/status", handle(async (req, res) => {
  noStore(res);
  const id = parseId(req.params.id);
  if (!id) throw new ApiError(400, "INVALID_ID", "Invalid resource id.");
  const resource = await service.getResourceBasics(id);
  if (!resource) throw new ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
  res.json({ resource, status: await service.getResourceStatus(id, resource.category) });
}));

// Resource details payload: status + choices for the form + report history.
router.get("/resources/:id/reports", handle(async (req, res) => {
  noStore(res);
  const id = parseId(req.params.id);
  if (!id) throw new ApiError(400, "INVALID_ID", "Invalid resource id.");
  const resource = await service.getResourceBasics(id);
  if (!resource) throw new ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
  const viewer = getSessionUser(req);
  const [reports, status] = await Promise.all([
    service.getReportsForResource(id, { viewerId: viewer?.id ?? null }),
    service.getResourceStatus(id, resource.category)
  ]);
  res.json({
    resource,
    status,
    expiryMinutes: model.EXPIRY_MINUTES,
    duplicateWindowMinutes: model.DUPLICATE_WINDOW_MINUTES,
    commentMaxLength: model.COMMENT_MAX_LENGTH,
    options: model.getConditionOptions(resource.category).map(option => option.value),
    optionBuckets: Object.fromEntries(
      model.getConditionOptions(resource.category).map(option => [option.value, model.bucketForCondition(resource.category, option.value)])
    ),
    viewer: { loggedIn: Boolean(viewer), isAdmin: Boolean(viewer?.isAdmin) },
    reports
  });
}));

// Submit a report. Server-side checks: signed in, valid id, condition allowed
// for this resource's category, optional comment <= 300 chars, one report per
// user/resource per 10 minutes.
router.post("/resources/:id/reports", requireLogin, handle(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw new ApiError(400, "INVALID_ID", "Invalid resource id.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const reportId = await service.createReportForUser({
    resourceId: id,
    userId: req.user.id,
    condition: body.condition,
    comment: body.comment
  });
  const [report, status] = await Promise.all([
    service.getReportById(reportId, req.user.id),
    service.getResourceStatus(id)
  ]);
  res.status(201).json({ report, status });
}));

module.exports = router;
