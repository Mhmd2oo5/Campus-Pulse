const crypto = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const authRoutes = require("./routes/auth.cjs");
const adminRoutes = require("./routes/admin.cjs");
const { attachCurrentUser } = require("./middleware/authMiddleware.cjs");
const { cleanupExpiredUnverifiedUsers } = require("./services/userService.cjs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const publicDir = path.resolve(__dirname, "../public");
const SESSION_COOKIE_NAME = "cp_session";
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.VERIFICATION_SECRET ||
  "dev-session-secret";

function parseCookies(cookieHeader = "") {
  const cookies = {};
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function signSessionToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ uid: Number(userId), exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) return null;
    const uid = Number(parsed.uid);
    return Number.isInteger(uid) && uid > 0 ? uid : null;
  } catch {
    return null;
  }
}

app.use(express.json());

app.use((req, res, next) => {
  const cookies = parseCookies(req.headers.cookie || "");
  req.userId = verifySessionToken(cookies[SESSION_COOKIE_NAME]);

  res.setSessionUser = (userId) => {
    res.cookie(SESSION_COOKIE_NAME, signSessionToken(userId), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
  };

  res.clearSessionUser = () => {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });
  };

  next();
});

app.use(attachCurrentUser);

app.use((req, res, next) => {
  if (req.path === "/" || req.path === "/index.html") {
    if (!req.userId) {
      return res.redirect("/login.html");
    }
  }
  if (req.path === "/admin.html") {
    if (!req.userId) {
      return res.redirect("/login.html");
    }
    if (!req.currentUser?.isAdmin) {
      return res.redirect("/index.html");
    }
  }
  next();
});

app.use(express.static(publicDir));
app.use(authRoutes);
app.use(adminRoutes);
app.use('/api/resources', require('./routes/resources.cjs').createResourceRouter());
// Member 2: reports, votes, status, dashboard (/api/...) and password reset (/api/auth/...)
app.use("/api", require("./routes/reporting.cjs"));
app.use(require("./routes/passwordReset.cjs"));

app.listen(PORT, () => {
  console.log(`Campus Pulse server listening on http://localhost:${PORT}`);
});

setInterval(() => {
  cleanupExpiredUnverifiedUsers().catch((err) => {
    console.error("Expired unverified user cleanup error:", err);
  });
}, 60 * 1000);
