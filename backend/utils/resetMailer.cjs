// Sends the password reset code. Uses the same SMTP_* variables as utils/mailer.cjs.
//
// Local testing without email: set RESET_CODE_TO_CONSOLE=true in .env and the code is
// printed in the server window instead of being emailed. It is refused when
// NODE_ENV=production, so it cannot silently expose codes on a deployed site.

const nodemailer = require("nodemailer");

function smtpConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.MAIL_FROM || user;
  if (!host || !user || !pass || !from) {
    throw new Error("Missing SMTP configuration. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in .env.");
  }
  return { from, options: { host, port, secure: process.env.SMTP_SECURE === "true" || port === 465, auth: { user, pass } } };
}

async function sendPasswordResetEmail({ to, firstName, code, ttlMinutes = 10 }) {
  if (process.env.RESET_CODE_TO_CONSOLE === "true" && process.env.NODE_ENV !== "production") {
    console.log(`[DEV ONLY] Password reset code for ${to}: ${code}`);
    return;
  }
  const { from, options } = smtpConfig();
  const transporter = nodemailer.createTransport(options);
  const greeting = firstName ? ` ${String(firstName).replace(/[<>&"]/g, "")}` : "";
  await transporter.sendMail({
    from,
    to,
    subject: "Campus Pulse — Reset your password",
    text: [
      `Hi${greeting},`,
      "",
      `Your Campus Pulse password reset code is: ${code}`,
      "",
      `This code expires in ${ttlMinutes} minutes.`,
      "If you did not ask to reset your password, you can ignore this email. Your password will not change."
    ].join("\n"),
    html: `
      <p>Hi${greeting},</p>
      <p>Your Campus Pulse password reset code is: <strong style="font-size:1.25rem;letter-spacing:0.15em;">${code}</strong></p>
      <p>This code expires in <strong>${ttlMinutes} minutes</strong>.</p>
      <p>If you did not ask to reset your password, you can ignore this email. Your password will not change.</p>`
  });
}

module.exports = { sendPasswordResetEmail };
