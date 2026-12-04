const crypto = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const pool = require("./config/db.cjs"); 
const authRoutes = require("./routes/auth.cjs");
const adminRoutes = require("./routes/admin.cjs");
const { attachCurrentUser } = require("./middleware/authMiddleware.cjs");
const { cleanupExpiredUnverifiedUsers } = require("./services/userService.cjs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const publicDir = path.resolve(__dirname, "../public");
const SESSION_COOKIE_NAME = "cp_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === "production";

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.VERIFICATION_SECRET ||
  (isProduction ? "" : "dev-session-secret");

if (!SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}

const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || `http://localhost:${PORT},http://127.0.0.1:${PORT}`)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
);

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

function generateSessionId() {
  return crypto.randomBytes(32).toString("hex");
}

function signSessionId(sid) {
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(sid)
    .digest("base64url");
  return `${sid}.${sig}`;
}

function verifySessionId(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!sid || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(sid)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  return sid;
}

function isHttpsRequest(req) {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (!proto) return false;
  const firstProto = String(proto).split(",")[0].trim().toLowerCase();
  return firstProto === "https";
}

function getCookieOptions(req, maxAge) {
  const opts = {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction || isHttpsRequest(req),
    path: "/"
  };
  if (typeof maxAge === "number") {
    opts.maxAge = maxAge;
  }
  return opts;
}

function getRequestOrigin(req) {
  const origin = req.get("origin");
  if (origin) return origin;
  const referer = req.get("referer");
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

app.use(express.json());

// CSRF / Origin check for state-changing requests
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    return next();
  }
  const requestOrigin = getRequestOrigin(req);
  if (!requestOrigin || !ALLOWED_ORIGINS.has(requestOrigin)) {
    return res.status(403).json({ error: "Invalid request origin" });
  }
  next();
});

// Server-side session middleware
app.use(async (req, res, next) => {
  const cookies = parseCookies(req.headers.cookie || "");
  const sid = verifySessionId(cookies[SESSION_COOKIE_NAME]);

  req.sessionId = null;
  req.userId = null;

  if (sid) {
    try {
      const [rows] = await pool.query(
        "SELECT user_id FROM sessions WHERE sid = ? AND expires_at > NOW() LIMIT 1",
        [sid]
      );
      if (rows.length > 0) {
        const uid = Number(rows[0].user_id);
        if (Number.isInteger(uid) && uid > 0) {
          req.sessionId = sid;
          req.userId = uid;
        }
      }
    } catch (err) {
      console.error("Session lookup error:", err);
    }
  }

  res.setSessionUser = async (userId) => {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new Error("Invalid userId for session");
    }
    const newSid = generateSessionId();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await pool.query(
      "INSERT INTO sessions (sid, user_id, expires_at) VALUES (?, ?, ?)",
      [newSid, uid, expiresAt]
    );

    req.sessionId = newSid;
    req.userId = uid;
    res.cookie(SESSION_COOKIE_NAME, signSessionId(newSid), getCookieOptions(req, SESSION_TTL_MS));
  };

  res.clearSessionUser = async () => {
    if (req.sessionId) {
      try {
        await pool.query("DELETE FROM sessions WHERE sid = ?", [req.sessionId]);
      } catch (err) {
        console.error("Session revocation error:", err);
      }
    }
    req.sessionId = null;
    req.userId = null;
    res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(req));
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

const PROTECTED_PAGES = new Set([
  "/",
  "/index.html",
  "/dashboard.html",
  "/main.html",
  "/report.html",
  "/admin.html"
]);

app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  if (!PROTECTED_PAGES.has(req.path)) return next();

  if (!req.userId) {
    return res.redirect(302, "/login.html");
  }
  if (req.path === "/admin.html" && !req.currentUser?.isAdmin) {
    return res.redirect(302, "/index.html");
  }
  return next();
});

app.use(express.static(publicDir));
app.use(authRoutes);
app.use(adminRoutes);
app.use("/api/resources", require("./routes/resources.cjs").createResourceRouter());
// Member 2: reports, votes, status, dashboard (/api/...) and password reset (/api/auth/...)
app.use("/api", require("./routes/reporting.cjs"));
app.use(require("./routes/passwordReset.cjs"));

async function cleanupExpiredRecords() {
  if (typeof cleanupExpiredUnverifiedUsers === "function") {
    await cleanupExpiredUnverifiedUsers();
  }
  await pool.query("DELETE FROM sessions WHERE expires_at <= NOW()");
}

if (!process.env.VERCEL) {
  setInterval(() => {
    cleanupExpiredRecords().catch((err) => {
      console.error("Expired record cleanup error:", err);
    });
  }, 60 * 1000);

  app.listen(PORT, () => {
    console.log(`Campus Pulse server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;