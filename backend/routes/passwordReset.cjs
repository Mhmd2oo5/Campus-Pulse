// Forgot password: request a code by email, then set a new password with the code.
//   POST /api/auth/forgot-password  { email }
//   POST /api/auth/reset-password   { email, code, newPassword }

const express = require("express");
const bcrypt = require("bcrypt");
const { getUserByEmail, setPasswordHash } = require("../services/userService.cjs");
const resets = require("../services/passwordResetService.cjs");
const mailer = require("../utils/resetMailer.cjs");

const router = express.Router();
const AUB_EMAIL_REGEX = /^[a-z0-9._%+-]+@mail\.aub\.edu$/i;
const MIN_PASSWORD = 6; // same minimum as signup
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after 72 bytes

const text = value => (typeof value === "string" ? value : "");

// Same answer whether or not the email has an account, so the form cannot be used to
// find out who is registered.
const SENT_MESSAGE = `If an account exists for that email, a 6-digit reset code has been sent. It expires in ${resets.CODE_TTL_MINUTES} minutes.`;
const INVALID_CODE_MESSAGE = "That code is incorrect or has expired. Check the code or request a new one.";

router.post("/api/auth/forgot-password", express.json({ limit: "10kb" }), async (req, res) => {
  try {
    const email = text(req.body?.email).trim().toLowerCase();
    if (!email || !AUB_EMAIL_REGEX.test(email) || email.length > 255) {
      return res.status(400).json({ message: "Email must be a valid @mail.aub.edu address." });
    }

    const user = await getUserByEmail(email);
    // Unknown or unverified accounts and requests inside the cooldown get the same reply and no email.
    if (!user || !user.is_email_verified || (await resets.secondsUntilResend(user.id)) > 0) {
      return res.status(200).json({ message: SENT_MESSAGE, cooldownSeconds: resets.RESEND_COOLDOWN_SECONDS });
    }

    const code = resets.generateCode();
    await resets.saveCode(user.id, resets.hashCode(email, code));
    try {
      await mailer.sendPasswordResetEmail({ to: email, firstName: user.first_name, code, ttlMinutes: resets.CODE_TTL_MINUTES });
    } catch (mailError) {
      await resets.clearCode(user.id); // let them try again straight away
      console.error("Password reset email error:", mailError.message);
      return res.status(500).json({ message: "We could not send the reset email right now. Please try again later." });
    }
    return res.status(200).json({ message: SENT_MESSAGE, cooldownSeconds: resets.RESEND_COOLDOWN_SECONDS });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ message: "Unable to start a password reset right now." });
  }
});

router.post("/api/auth/reset-password", express.json({ limit: "10kb" }), async (req, res) => {
  try {
    const email = text(req.body?.email).trim().toLowerCase();
    const code = text(req.body?.code).trim();
    const newPassword = text(req.body?.newPassword);

    if (!email || !AUB_EMAIL_REGEX.test(email) || email.length > 255) {
      return res.status(400).json({ message: "Email must be a valid @mail.aub.edu address." });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Enter the 6-digit code from your email." });
    }
    if (newPassword.length < MIN_PASSWORD) {
      return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD} characters.` });
    }
    if (Buffer.byteLength(newPassword, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(400).json({ message: `Password must be at most ${MAX_PASSWORD_BYTES} characters.` });
    }

    const user = await getUserByEmail(email);
    if (!user || !user.is_email_verified) {
      return res.status(400).json({ message: INVALID_CODE_MESSAGE });
    }

    const result = await resets.checkCode(user.id, email, code);
    if (result === "locked") {
      return res.status(423).json({ message: "Too many incorrect attempts. Request a new code to try again." });
    }
    if (result !== "ok") {
      return res.status(400).json({ message: INVALID_CODE_MESSAGE });
    }

    await setPasswordHash(user.id, await bcrypt.hash(newPassword, 10));
    await resets.clearCode(user.id); // a code works once
    return res.status(200).json({ message: "Your password has been updated. You can now log in." });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ message: "Unable to reset the password right now." });
  }
});

module.exports = router;
