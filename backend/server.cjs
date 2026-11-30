const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const authRoutes = require("./routes/auth.cjs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const publicDir = path.resolve(__dirname, "../public");

app.use(express.json());
app.use(express.static(publicDir));

app.use(authRoutes);

app.listen(PORT, () => {
  console.log(`Campus Pulse server listening on http://localhost:${PORT}`);
});

const { cleanupExpiredUnverifiedUsers } = require("./services/userService.cjs");

setInterval(() => {
  cleanupExpiredUnverifiedUsers().catch((err) => {
    console.error("Expired unverified user cleanup error:", err);
  });
}, 60 * 1000);