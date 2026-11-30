const nodemailer = require("nodemailer");

function getMailerConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.MAIL_FROM || user;

  if (!host || !user || !pass || !from) {
    throw new Error(
      "Missing SMTP configuration. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM in .env."
    );
  }

  const secure =
    process.env.SMTP_SECURE === "true" || port === 465;

  return {
    from,
    transportOptions: {
      host,
      port,
      secure,
      auth: {
        user,
        pass
      }
    }
  };
}

let cachedTransporter = null;
let cachedSignature = null;

function getTransporter() {
  const { from, transportOptions } = getMailerConfig();
  const signature = JSON.stringify({ from, transportOptions });

  if (!cachedTransporter || cachedSignature !== signature) {
    cachedTransporter = nodemailer.createTransport(transportOptions);
    cachedSignature = signature;
  }

  return { transporter: cachedTransporter, from };
}

async function sendVerificationEmail({ to, firstName, code }) {
  const { transporter, from } = getTransporter();
  const greetingName = firstName ? ` ${firstName}` : "";

  await transporter.sendMail({
    from,
    to,
    subject: "Campus Pulse — Verify your @mail.aub.edu email",
    text: [
      `Hi${greetingName},`,
      "",
      `Your Campus Pulse verification code is: ${code}`,
      "",
      "This code expires in 10 minutes.",
      "If you did not create an account on Campus Pulse, you can ignore this email."
    ].join("\n"),
    html: `
      <p>Hi${greetingName},</p>
      <p>Your Campus Pulse verification code is: <strong style="font-size: 1.25rem; letter-spacing: 0.15em;">${code}</strong></p>
      <p>This code expires in <strong>10 minutes</strong>.</p>
      <p>If you did not create an account on Campus Pulse, you can ignore this email.</p>
    `
  });
}

module.exports = { sendVerificationEmail };