// Password reset codes. Only a keyed hash of the 6-digit code is stored, never the code.
// Table: password_resets (see backend/sql/password_reset.sql), created on first use.

const crypto = require("node:crypto");
const pool = require("../config/db.cjs");

const CODE_TTL_MINUTES = 10; // a code works for 10 minutes
const RESEND_COOLDOWN_SECONDS = 120; // at most one new code every 2 minutes
const MAX_ATTEMPTS = 5; // wrong guesses allowed per code

let tableReady = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        user_id INT UNSIGNED PRIMARY KEY,
        code_hash VARCHAR(64) NOT NULL,
        expires_at DATETIME NOT NULL,
        last_sent_at DATETIME NOT NULL,
        attempts INT UNSIGNED NOT NULL DEFAULT 0,
        CONSTRAINT fk_password_resets_user
          FOREIGN KEY (user_id) REFERENCES users(id)
          ON DELETE CASCADE
      )`).catch(error => { tableReady = null; throw error; });
  }
  return tableReady;
}

function generateCode() {
  return String(crypto.randomInt(100000, 1000000));
}

// Keyed hash; the "reset:" prefix means a signup verification code can never be replayed here.
function hashCode(email, code) {
  const secret = process.env.VERIFICATION_SECRET || process.env.SESSION_SECRET || "dev-verification-secret";
  return crypto.createHmac("sha256", secret).update(`reset:${String(email).trim().toLowerCase()}:${code}`).digest("hex");
}

// Seconds the user must still wait before a new code may be sent (0 = may send now).
async function secondsUntilResend(userId) {
  await ensureTable();
  const [rows] = await pool.execute(
    `SELECT GREATEST(0, ? - TIMESTAMPDIFF(SECOND, last_sent_at, UTC_TIMESTAMP())) AS wait_seconds
     FROM password_resets WHERE user_id = ?`,
    [RESEND_COOLDOWN_SECONDS, userId]
  );
  return rows[0] ? Number(rows[0].wait_seconds) : 0;
}

// Stores a fresh code (replacing any earlier one) and resets the attempt counter.
async function saveCode(userId, codeHash) {
  await ensureTable();
  await pool.execute(
    `INSERT INTO password_resets (user_id, code_hash, expires_at, last_sent_at, attempts)
     VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ${CODE_TTL_MINUTES} MINUTE, UTC_TIMESTAMP(), 0)
     ON DUPLICATE KEY UPDATE
       code_hash = VALUES(code_hash),
       expires_at = VALUES(expires_at),
       last_sent_at = VALUES(last_sent_at),
       attempts = 0`,
    [userId, codeHash]
  );
}

async function clearCode(userId) {
  await ensureTable();
  await pool.execute("DELETE FROM password_resets WHERE user_id = ?", [userId]);
}

// Checks a submitted code. Every guess is counted BEFORE it is compared (one atomic
// UPDATE), so parallel guesses cannot exceed MAX_ATTEMPTS.
// Returns "ok" | "invalid" (wrong, expired or no code) | "locked" (too many wrong guesses).
async function checkCode(userId, email, code) {
  await ensureTable();
  const [counted] = await pool.execute(
    `UPDATE password_resets
     SET attempts = attempts + 1
     WHERE user_id = ? AND attempts < ? AND expires_at > UTC_TIMESTAMP()`,
    [userId, MAX_ATTEMPTS]
  );

  const [rows] = await pool.execute(
    `SELECT code_hash, attempts, (expires_at > UTC_TIMESTAMP()) AS is_current
     FROM password_resets WHERE user_id = ?`,
    [userId]
  );
  const row = rows[0];
  if (!row || !Number(row.is_current)) return "invalid";
  if (counted.affectedRows === 0) return "locked"; // current code, but all attempts are used

  const submitted = Buffer.from(hashCode(email, code), "utf8");
  const stored = Buffer.from(String(row.code_hash), "utf8");
  const match = submitted.length === stored.length && crypto.timingSafeEqual(submitted, stored);
  if (match) return "ok";
  return Number(row.attempts) >= MAX_ATTEMPTS ? "locked" : "invalid";
}

module.exports = {
  CODE_TTL_MINUTES, RESEND_COOLDOWN_SECONDS, MAX_ATTEMPTS,
  ensureTable, generateCode, hashCode, secondsUntilResend, saveCode, clearCode, checkCode
};
