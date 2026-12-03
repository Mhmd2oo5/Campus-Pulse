// Mounts all of Member 2's API routes.
// In server.js:   app.use("/api", require("./backend/routes/reporting.cjs"));
const express = require("express");

const router = express.Router();
router.use(require("./reports.cjs"));
router.use(require("./votes.cjs"));
router.use(require("./dashboard.cjs"));

module.exports = router;
