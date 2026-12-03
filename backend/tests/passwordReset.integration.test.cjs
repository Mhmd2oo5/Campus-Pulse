// Integration tests for forgot/reset password against a REAL MySQL/MariaDB database.
// Skipped unless TEST_DB_HOST is set. Uses a throw-away database (campus_pulse_reset_test).
//   TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD= node --test backend/tests/passwordReset.integration.test.cjs

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

test("password reset API", { skip: process.env.TEST_DB_HOST ? false : "set TEST_DB_HOST to run" }, async t => {
  const mysql = require("mysql2/promise");
  const bcrypt = require("bcrypt");
  const express = require("express");
  const dbName = "campus_pulse_reset_test";
  const conn = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306), user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || "" };
  process.env.VERIFICATION_SECRET = "test-secret";

  const admin = await mysql.createConnection({ ...conn, multipleStatements: true });
  await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\`; CREATE DATABASE \`${dbName}\`; USE \`${dbName}\`;`);
  await admin.query(fs.readFileSync(path.join(__dirname, "../sql/schema.sql"), "utf8")
    .replace(/CREATE DATABASE[^;]*;/i, "").replace(/USE [^;]*;/i, ""));
  const pool = mysql.createPool({ ...conn, database: dbName, connectionLimit: 10 });
  const dbPath = require.resolve("../config/db.cjs");
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };

  const oldHash = await bcrypt.hash("old-password", 4);
  await pool.query(`INSERT INTO users (first_name,last_name,email,password_hash,is_email_verified) VALUES
    ('Ana','Verified','ana@mail.aub.edu', ?, 1), ('Ben','Unverified','ben@mail.aub.edu', ?, 0), ('Cy','Other','cy@mail.aub.edu', ?, 1)`, [oldHash, oldHash, oldHash]);

  // Capture "emails" instead of sending them.
  const mailer = require("../utils/resetMailer.cjs");
  const sent = [];
  let failMail = false;
  mailer.sendPasswordResetEmail = async args => { if (failMail) throw new Error("smtp down"); sent.push(args); };

  const app = express();
  app.use(require("../routes/passwordReset.cjs"));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  t.after(async () => { server.close(); await pool.end(); await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``); await admin.end(); });

  const post = async (url, body) => {
    const r = await fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const forgot = email => post("/forgot-password", { email });
  const reset = (email, code, newPassword = "new-password") => post("/reset-password", { email, code, newPassword });
  const ana = "ana@mail.aub.edu";
  const userId = async email => (await pool.query("SELECT id FROM users WHERE email = ?", [email]))[0][0].id;
  const row = async email => (await pool.query("SELECT * FROM password_resets WHERE user_id = ?", [await userId(email)]))[0][0];
  const expireCooldown = async email => pool.query("UPDATE password_resets SET last_sent_at = UTC_TIMESTAMP() - INTERVAL 3 MINUTE WHERE user_id = ?", [await userId(email)]);

  await t.test("forgot-password: bad email is rejected; unknown and unverified accounts get the same reply and no email", async () => {
    assert.equal((await forgot("nope@gmail.com")).status, 400);
    assert.equal((await forgot(undefined)).status, 400);
    const known = await forgot(ana);
    const unknown = await forgot("ghost@mail.aub.edu");
    const unverified = await forgot("ben@mail.aub.edu");
    assert.equal(unknown.status, 200);
    assert.equal(unverified.status, 200);
    assert.equal(unknown.body.message, known.body.message, "cannot tell who is registered");
    assert.equal(sent.length, 1, "only the verified account got an email");
    assert.equal(sent[0].to, ana);
    assert.match(sent[0].code, /^\d{6}$/);
  });

  await t.test("the code is stored only as a hash, with a 10 minute expiry", async () => {
    const stored = await row(ana);
    assert.notEqual(stored.code_hash, sent[0].code);
    assert.equal(stored.code_hash.length, 64);
    const [[{ minutes }]] = await pool.query("SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), expires_at) / 60 AS minutes FROM password_resets");
    assert.ok(minutes > 9 && minutes <= 10, `expires in ${minutes} min`);
  });

  await t.test("a second request inside the 2 minute cooldown sends nothing new", async () => {
    const before = sent.length;
    assert.equal((await forgot(ana)).status, 200);
    assert.equal(sent.length, before);
  });

  await t.test("reset-password validates its input", async () => {
    const code = sent[0].code;
    assert.equal((await reset("bad", code)).status, 400);
    assert.equal((await reset(ana, "12345")).status, 400);
    assert.equal((await reset(ana, "abcdef")).status, 400);
    assert.equal((await reset(ana, code, "12345")).status, 400, "too short");
    assert.equal((await reset(ana, code, "x".repeat(73))).status, 400, "too long for bcrypt");
    const stored = await row(ana);
    assert.equal(Number(stored.attempts), 0, "input errors do not use up attempts");
  });

  await t.test("wrong code is rejected with the generic message; unknown and unverified emails look identical", async () => {
    const wrong = sent[0].code === "000000" ? "111111" : "000000";
    const bad = await reset(ana, wrong);
    assert.equal(bad.status, 400);
    const ghost = await reset("ghost@mail.aub.edu", wrong);
    const unverified = await reset("ben@mail.aub.edu", wrong);
    assert.deepEqual([ghost.status, unverified.status], [400, 400]);
    assert.equal(ghost.body.message, bad.body.message);
    assert.equal((await reset("cy@mail.aub.edu", sent[0].code)).status, 400, "another user's account cannot use Ana's code");
  });

  await t.test("a signup verification code cannot be replayed as a reset code", async () => {
    const forged = crypto.createHmac("sha256", "test-secret").update(`${ana}:123456`).digest("hex"); // signup-style hash
    await pool.query("UPDATE password_resets SET code_hash = ?, attempts = 0 WHERE user_id = ?", [forged, await userId(ana)]);
    assert.equal((await reset(ana, "123456")).status, 400);
    await pool.query("UPDATE password_resets SET attempts = 0 WHERE user_id = ?", [await userId(ana)]);
  });

  await t.test("5 wrong guesses lock the code, even for the correct code afterwards", async () => {
    await expireCooldown(ana);
    await forgot(ana);
    const good = sent[sent.length - 1].code;
    const wrong = good === "000000" ? "111111" : "000000";
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await reset(ana, wrong)).status);
    assert.deepEqual(results, [400, 400, 400, 400, 423]);
    assert.equal((await reset(ana, good)).status, 423, "correct code is refused once locked");
    // requesting a new code unlocks
    await expireCooldown(ana);
    await forgot(ana);
    assert.equal(Number((await row(ana)).attempts), 0);
  });

  await t.test("parallel guessing cannot exceed 5 attempts", async () => {
    const good = sent[sent.length - 1].code;
    const wrong = good === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: 25 }, () => reset(ana, wrong)));
    assert.equal(Number((await row(ana)).attempts), 5);
    assert.equal((await reset(ana, good)).status, 423);
    await expireCooldown(ana);
    await forgot(ana);
  });

  await t.test("an expired code is rejected", async () => {
    const good = sent[sent.length - 1].code;
    await pool.query("UPDATE password_resets SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE user_id = ?", [await userId(ana)]);
    assert.equal((await reset(ana, good)).status, 400);
    await expireCooldown(ana);
    await forgot(ana); // fresh code
  });

  await t.test("the correct code sets the new password, works once, and the old password stops working", async () => {
    const good = sent[sent.length - 1].code;
    const ok = await reset(ana, good, "brand-new-pass");
    assert.equal(ok.status, 200);
    const [[user]] = await pool.query("SELECT password_hash FROM users WHERE email = ?", [ana]);
    assert.equal(await bcrypt.compare("brand-new-pass", user.password_hash), true);
    assert.equal(await bcrypt.compare("old-password", user.password_hash), false);
    assert.equal(await row(ana), undefined, "code is deleted after use");
    assert.equal((await reset(ana, good, "another-pass-1")).status, 400, "cannot be reused");
  });

  await t.test("if the email cannot be sent: 500, and the user may retry immediately", async () => {
    await expireCooldown(ana).catch(() => {});
    failMail = true;
    const failed = await forgot(ana);
    assert.equal(failed.status, 500);
    assert.equal(await row(ana), undefined);
    failMail = false;
    const before = sent.length;
    assert.equal((await forgot(ana)).status, 200);
    assert.equal(sent.length, before + 1);
  });
});
