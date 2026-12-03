const express = require("express");
const service = require("../services/statusService.cjs");
const { handle, noStore } = require("./http.cjs");

const router = express.Router();

// Public aggregate numbers for the dashboard (no sign-in needed).
router.get("/dashboard", handle(async (req, res) => {
  noStore(res);
  res.json(await service.getDashboardData());
}));

module.exports = router;
