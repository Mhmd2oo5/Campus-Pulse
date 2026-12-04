const crypto = require("node:crypto");
const express = require("express");
const bcrypt = require("bcrypt");
const {
  getUserById,
  getUserByEmail,
  createUser,
  setVerificationCode,
  incrementVerificationAttempts,
  setEmailVerified,
  deleteUserById,
  deleteExpiredUnverifiedUserByEmail,
  cleanupExpiredUnverifiedUsers,
  isVerificationCodeExpired
} = require("../services/userService.cjs");
const { sendVerificationEmail } = require("../utils/mailer.cjs");

const router = express.Router();
const AUB_EMAIL_REGEX = /^[a-z0-9._%+-]+@mail\.aub\.edu$/i;
const MAX_ATTEMPTS = 10;
const CODE_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 120; // 2 minutes

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashVerificationCode(email, code) {
  const secret = process.env.VERIFICATION_SECRET || process.env.SESSION_SECRET || "dev-verification-secret";
  return crypto
    .createHmac("sha256", secret)
    .update(`${email.trim().toLowerCase()}:${code}`)
    .digest("hex");
}

function toUtcSqlDateTime(dateObj) {
  return dateObj.toISOString().slice(0, 19).replace("T", " ");
}

function parseSqlUtcDateMs(value) {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const str = String(value).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(str)
    ? `${str.replace(" ", "T")}Z`
    : str;
  return new Date(normalized).getTime();
}

async function issueNewVerificationCode(user) {
  const now = new Date();
  const code = generateSixDigitCode();
  const codeHash = hashVerificationCode(user.email, code);
  const expiresAt = new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000);

  await setVerificationCode(user.id, {
    codeHash,
    expiresAt: toUtcSqlDateTime(expiresAt),
    sentAt: toUtcSqlDateTime(now)
  });

  await sendVerificationEmail({
    to: user.email,
    firstName: user.first_name,
    code
  });

  return { expiresAt, sentAt: now };
}

// POST /api/auth/register
router.post("/api/auth/register", async (req, res) => {
  try {
    await cleanupExpiredUnverifiedUsers();

    const firstName = typeof req.body.firstName === "string" ? req.body.firstName.trim() : "";
    const lastName = typeof req.body.lastName === "string" ? req.body.lastName.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!firstName || !lastName) {
      return res.status(400).json({ message: "First name and last name are required." });
    }

    if (!email || !AUB_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: "Email must be a valid @mail.aub.edu address." });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const existingUser = await getUserByEmail(email, { includeVerificationHash: true });
    if (existingUser) {
      if (!existingUser.is_email_verified && Number(existingUser.verification_attempts || 0) >= MAX_ATTEMPTS) {
        return res.status(423).json({
          message: "This email has exceeded the maximum verification attempts and is locked from registering until the 1-hour window expires."
        });
      }
      return res.status(409).json({ message: "An account with this @mail.aub.edu email already exists." });
    }

    const now = new Date();
    const code = generateSixDigitCode();
    const codeHash = hashVerificationCode(email, code);
    const expiresAt = new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000);
    const passwordHash = await bcrypt.hash(password, 10);

    const createdUser = await createUser({
      firstName,
      lastName,
      email,
      passwordHash,
      isAdmin: false,
      isEmailVerified: false,
      verificationCodeHash: codeHash,
      verificationExpiresAt: toUtcSqlDateTime(expiresAt),
      verificationLastSentAt: toUtcSqlDateTime(now)
    });

    try {
      await sendVerificationEmail({
        to: email,
        firstName,
        code
      });
    } catch (mailErr) {
      await deleteUserById(createdUser.id);
      throw mailErr;
    }

    return res.status(201).json({
      message: "Account created. A 6-digit verification code has been sent to your @mail.aub.edu email.",
      requiresVerification: true,
      email: createdUser.email,
      user: createdUser
    });
  } catch (err) {
    if (err && err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "An account with this @mail.aub.edu email already exists." });
    }
    console.error("Registration error:", err);
    return res.status(500).json({ message: "Unable to register account right now." });
  }
});

// POST /api/auth/verify-email
router.post("/api/auth/verify-email", async (req, res) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";

    if (!email || !AUB_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: "Valid @mail.aub.edu email is required." });
    }

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Please enter the 6-digit verification code." });
    }

    const deletedExpired = await deleteExpiredUnverifiedUserByEmail(email);
    if (deletedExpired) {
      return res.status(410).json({
        message: "Verification window expired after 1 hour. Please sign up again."
      });
    }

    const user = await getUserByEmail(email, { includeVerificationHash: true });
    if (!user) {
      return res.status(404).json({ message: "No account found for this email." });
    }

    if (user.is_email_verified) {
      const verifiedUser = await getUserByEmail(email);
      return res.status(200).json({
        message: "Email is already verified.",
        user: verifiedUser
      });
    }

    const attempts = Number(user.verification_attempts || 0);
    if (attempts >= MAX_ATTEMPTS) {
      return res.status(423).json({
        message: "Too many incorrect attempts (10/10). This registration is locked."
      });
    }

    const expired = await isVerificationCodeExpired(user.id);
    if (expired) {
      return res.status(400).json({
        message: "Verification code has expired."
      });
    }

    const submittedHash = hashVerificationCode(email, code);
    const storedBuf = Buffer.from(user.verification_code_hash, "utf8");
    const submittedBuf = Buffer.from(submittedHash, "utf8");
    const isValid = storedBuf.length === submittedBuf.length && crypto.timingSafeEqual(storedBuf, submittedBuf);

    if (!isValid) {
      await incrementVerificationAttempts(user.id);
      const nextAttempts = attempts + 1;
      const remaining = Math.max(0, MAX_ATTEMPTS - nextAttempts);

      if (nextAttempts >= MAX_ATTEMPTS) {
        return res.status(423).json({
          message: "Maximum 10 verification attempts reached. This account is now locked from verification and registration."
        });
      }

      return res.status(400).json({
        message: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
      });
    }

    await setEmailVerified(user.id, true);
    const verifiedUser = await getUserByEmail(email);

    return res.status(200).json({
      message: "Email verified successfully.",
      user: verifiedUser
    });
  } catch (err) {
    console.error("Verify email error:", err);
    return res.status(500).json({ message: "Unable to verify email right now." });
  }
});

// POST /api/auth/resend-code
router.post("/api/auth/resend-code", async (req, res) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!email || !AUB_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: "Valid @mail.aub.edu email is required." });
    }

    const deletedExpired = await deleteExpiredUnverifiedUserByEmail(email);
    if (deletedExpired) {
      return res.status(410).json({
        message: "Verification window expired after 1 hour. Please sign up again."
      });
    }

    const user = await getUserByEmail(email, { includeVerificationHash: true });
    if (!user) {
      return res.status(404).json({ message: "No account found for this email." });
    }

    if (user.is_email_verified) {
      return res.status(400).json({ message: "This email is already verified." });
    }

    if (Number(user.verification_attempts || 0) >= MAX_ATTEMPTS) {
      return res.status(423).json({
        message: "Maximum 10 verification attempts reached. Resending is locked."
      });
    }

    if (user.verification_last_sent_at) {
      const lastSentMs = parseSqlUtcDateMs(user.verification_last_sent_at);
      const elapsedSeconds = Math.floor((Date.now() - lastSentMs) / 1000);
      if (elapsedSeconds < RESEND_COOLDOWN_SECONDS) {
        const waitSeconds = RESEND_COOLDOWN_SECONDS - elapsedSeconds;
        return res.status(429).json({
          message: `Please wait ${waitSeconds} second${waitSeconds === 1 ? "" : "s"} before requesting a new code.`,
          retryAfterSeconds: waitSeconds
        });
      }
    }

    await issueNewVerificationCode(user);

    return res.status(200).json({
      message: "A new verification code has been sent to your @mail.aub.edu email.",
      cooldownSeconds: RESEND_COOLDOWN_SECONDS
    });
  } catch (err) {
    console.error("Resend code error:", err);
    return res.status(500).json({ message: "Unable to resend verification code right now." });
  }
});

// POST /api/auth/login
router.post("/api/auth/login", async (req, res) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    if (!AUB_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: "Email must be a valid @mail.aub.edu address." });
    }

    const deletedExpired = await deleteExpiredUnverifiedUserByEmail(email);
    if (deletedExpired) {
      return res.status(401).json({
        message: "Your unverified registration expired after 1 hour. Please sign up again."
      });
    }

    const userRecord = await getUserByEmail(email, {
      includePasswordHash: true,
      includeVerificationHash: true
    });
    if (!userRecord || !userRecord.password_hash) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(password, userRecord.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    if (!userRecord.is_email_verified) {
      const expired = await isVerificationCodeExpired(userRecord.id);
      if (expired && Number(userRecord.verification_attempts || 0) < MAX_ATTEMPTS) {
        await issueNewVerificationCode(userRecord);
      }

      return res.status(403).json({
        message: "Please verify your @mail.aub.edu email before logging in.",
        requiresVerification: true,
        email: userRecord.email
      });
    }

    if (typeof res.setSessionUser === "function") {
      await res.setSessionUser(userRecord.id);
    }

    const { password_hash, verification_code_hash, ...safeUser } = userRecord;
    safeUser.is_admin = Boolean(userRecord.is_admin);

    return res.status(200).json({
      message: "Logged in successfully.",
      user: safeUser
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ message: "Unable to log in right now." });
  }
});

// GET /api/auth/me
router.get("/api/auth/me", async (req, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ authenticated: false, user: null });
    }

    const user = await getUserById(req.userId);
    if (!user || !user.is_email_verified) {
      if (typeof res.clearSessionUser === "function") res.clearSessionUser();
      return res.status(401).json({ authenticated: false, user: null });
    }

    return res.status(200).json({
      authenticated: true,
      user: {
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        email: user.email,
        is_admin: Boolean(user.is_admin),
        is_email_verified: Boolean(user.is_email_verified)
      }
    });
  } catch (err) {
    console.error("Auth me error:", err);
    return res.status(500).json({ authenticated: false, user: null });
  }
});

// POST /api/auth/logout
router.post("/api/auth/logout", async (req, res) => {
  if (typeof res.clearSessionUser === "function") await res.clearSessionUser();
  return res.status(200).json({ message: "Logged out." });
});

module.exports = router;