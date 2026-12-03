// Integration tests for Member 2's API against a REAL MySQL/MariaDB database.
// They are skipped unless TEST_DB_HOST is set, so `node --test` stays green on
// machines without a test database. They never touch your real campus_pulse DB:
// they create and reset a separate database (default: campus_pulse_test).
//
//   TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD= \
//   node --test backend/tests/reporting.integration.test.cjs

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ENABLED = Boolean(process.env.TEST_DB_HOST);

test("Member 2 API acceptance cases", { skip: ENABLED ? false : "set TEST_DB_HOST to run" }, async t => {
  const mysql = require("mysql2/promise");
  const express = require("express");
  const dbName = process.env.TEST_DB_NAME || "campus_pulse_test";
  const conn = { host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306), user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || "" };

  // 1. Fresh test database from the real schema.
  const admin = await mysql.createConnection({ ...conn, multipleStatements: true });
  await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\`; CREATE DATABASE \`${dbName}\`; USE \`${dbName}\`;`);
  const schema = fs.readFileSync(path.join(__dirname, "../sql/schema.sql"), "utf8")
    .replace(/CREATE DATABASE[^;]*;/i, "").replace(/USE [^;]*;/i, "");
  await admin.query(schema);

  // 2. Point the services at the test database (replaces config/db.cjs for this process).
  const pool = mysql.createPool({ ...conn, database: dbName, connectionLimit: 10 });
  const dbPath = require.resolve("../config/db.cjs");
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };

  // 3. Seed: 3 users, one resource per category (+ an inactive one).
  await pool.query(`INSERT INTO users (first_name,last_name,email,password_hash) VALUES
    ('Alice','Adams','a@t.test','x'),('Bob','Brown','b@t.test','x'),('Carol','Clark','c@t.test','x')`);
  await pool.query(`INSERT INTO resources (name,building,category,is_active) VALUES
    ('Main Library','West','Study area',1),('Lab A','Eng','Computer lab',1),
    ('Printer P2','Library','Printer',1),('Central Cafeteria','Student','Cafeteria',1),
    ('Closed Printer','Eng','Printer',0)`);
  const ids = {};
  for (const row of (await pool.query("SELECT id,name FROM resources"))[0]) ids[row.name] = row.id;

  // 4. App with a fake session: the header x-test-user stands in for Member 1's login.
  const app = express();
  app.use((req, _res, next) => {
    // Same shape as backend/server.cjs + authMiddleware.cjs: req.currentUser is the user or null.
    const id = req.get("x-test-user");
    req.userId = id ? Number(id) : null;
    req.currentUser = id ? { id: Number(id), isAdmin: false } : null;
    next();
  });
  app.use("/api", require("../routes/reporting.cjs"));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => { server.close(); await pool.end(); await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``); await admin.end(); });

  const call = async (method, url, { user, body } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": String(user) } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  };
  const [ALICE, BOB, CAROL] = [1, 2, 3];
  const lib = ids["Main Library"];

  await t.test("unauthorized posting is rejected (401)", async () => {
    const r = await call("POST", `/resources/${lib}/reports`, { body: { condition: "Quiet" } });
    assert.equal(r.status, 401);
    assert.equal(r.body.code, "AUTH_REQUIRED");
  });

  await t.test("a user the server did not accept (req.currentUser null) is signed out even if req.userId is set", async () => {
    const app2 = express();
    app2.use((req, _res, next) => { req.userId = 1; req.currentUser = null; next(); });
    app2.use("/api", require("../routes/reporting.cjs"));
    const s2 = await new Promise(resolve => { const x = app2.listen(0, "127.0.0.1", () => resolve(x)); });
    const r = await fetch(`http://127.0.0.1:${s2.address().port}/api/resources/${lib}/reports`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ condition: "Quiet" }) });
    s2.close();
    assert.equal(r.status, 401);
  });

  await t.test("invalid condition is rejected (400), including another category's options", async () => {
    let r = await call("POST", `/resources/${lib}/reports`, { user: ALICE, body: { condition: "Banana" } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "INVALID_CONDITION");
    r = await call("POST", `/resources/${ids["Central Cafeteria"]}/reports`, { user: ALICE, body: { condition: "Working" } });
    assert.equal(r.status, 400);
    r = await call("POST", `/resources/${lib}/reports`, { user: ALICE, body: {} });
    assert.equal(r.status, 400);
    r = await call("POST", `/resources/${lib}/reports`, { user: ALICE, body: { condition: "Quiet", comment: "x".repeat(301) } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "INVALID_COMMENT");
  });

  await t.test("unknown / inactive resources are rejected", async () => {
    assert.equal((await call("POST", "/resources/99999/reports", { user: ALICE, body: { condition: "Quiet" } })).status, 404);
    assert.equal((await call("POST", `/resources/${ids["Closed Printer"]}/reports`, { user: ALICE, body: { condition: "Working" } })).status, 409);
    assert.equal((await call("POST", "/resources/abc/reports", { user: ALICE, body: { condition: "Quiet" } })).status, 400);
  });

  let aliceReportId;
  await t.test("valid report is stored with a server timestamp and changes the status", async () => {
    const r = await call("POST", `/resources/${lib}/reports`, { user: ALICE, body: { condition: "Quiet", comment: "<b>desks free</b>" } });
    assert.equal(r.status, 201);
    aliceReportId = r.body.report.id;
    assert.equal(r.body.report.condition, "Quiet");
    assert.equal(r.body.report.comment, "<b>desks free</b>", "comments are stored as plain text; the client renders them with textContent");
    assert.ok(Math.abs(Date.parse(r.body.report.createdAt) - Date.now()) < 60_000, "timestamp is set by the server");
    assert.equal(r.body.status.status, "Favorable");
  });

  await t.test("duplicate report by the same user within 10 minutes is rejected (429)", async () => {
    const r = await call("POST", `/resources/${lib}/reports`, { user: ALICE, body: { condition: "Crowded" } });
    assert.equal(r.status, 429);
    assert.equal(r.body.code, "DUPLICATE_REPORT");
    assert.ok(r.body.retryAfterSeconds > 0 && r.body.retryAfterSeconds <= 600);
    // A different user, or the same user on a different resource, is fine.
    assert.equal((await call("POST", `/resources/${lib}/reports`, { user: BOB, body: { condition: "Crowded" } })).status, 201);
    assert.equal((await call("POST", `/resources/${ids["Printer P2"]}/reports`, { user: ALICE, body: { condition: "Working" } })).status, 201);
  });

  await t.test("two simultaneous reports by one user create only one", async () => {
    const results = await Promise.all([1, 2, 3, 4].map(() =>
      call("POST", `/resources/${ids["Lab A"]}/reports`, { user: CAROL, body: { condition: "Full" } })));
    assert.equal(results.filter(r => r.status === 201).length, 1);
    assert.equal(results.filter(r => r.status === 429).length, 3);
  });

  await t.test("after the 10 minute window the same user can report again", async () => {
    await pool.query("UPDATE reports SET created_at = CURRENT_TIMESTAMP - INTERVAL 11 MINUTE WHERE user_id = ? AND resource_id = ?", [CAROL, ids["Lab A"]]);
    assert.equal((await call("POST", `/resources/${ids["Lab A"]}/reports`, { user: CAROL, body: { condition: "Many computers free" } })).status, 201);
  });

  await t.test("self-voting is rejected (403) and votes need a login (401)", async () => {
    let r = await call("PUT", `/reports/${aliceReportId}/vote`, { user: ALICE, body: { vote: "confirm" } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "SELF_VOTE_NOT_ALLOWED");
    r = await call("PUT", `/reports/${aliceReportId}/vote`, { body: { vote: "confirm" } });
    assert.equal(r.status, 401);
    r = await call("PUT", `/reports/${aliceReportId}/vote`, { user: BOB, body: { vote: "maybe" } });
    assert.equal(r.status, 400);
    assert.equal((await call("PUT", "/reports/99999/vote", { user: BOB, body: { vote: "confirm" } })).status, 404);
  });

  await t.test("votes can be changed and totals update immediately", async () => {
    let r = await call("PUT", `/reports/${aliceReportId}/vote`, { user: BOB, body: { vote: "confirm" } });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.confirmCount, r.body.disputeCount, r.body.myVote], [1, 0, "confirm"]);
    r = await call("PUT", `/reports/${aliceReportId}/vote`, { user: CAROL, body: { vote: "confirm" } });
    assert.deepEqual([r.body.confirmCount, r.body.disputeCount], [2, 0]);
    r = await call("PUT", `/reports/${aliceReportId}/vote`, { user: BOB, body: { vote: "dispute" } });
    assert.deepEqual([r.body.confirmCount, r.body.disputeCount, r.body.myVote], [1, 1, "dispute"]);
    const [rows] = await pool.query("SELECT COUNT(*) AS n FROM votes WHERE report_id = ? AND user_id = ?", [aliceReportId, BOB]);
    assert.equal(Number(rows[0].n), 1, "still exactly one vote row for that user");
    r = await call("DELETE", `/reports/${aliceReportId}/vote`, { user: BOB });
    assert.deepEqual([r.body.confirmCount, r.body.disputeCount, r.body.myVote], [1, 0, null]);
  });

  await t.test("simultaneous votes by one user leave a single vote row", async () => {
    await Promise.all([1, 2, 3, 4, 5].map(i =>
      call("PUT", `/reports/${aliceReportId}/vote`, { user: BOB, body: { vote: i % 2 ? "confirm" : "dispute" } })));
    const [rows] = await pool.query("SELECT COUNT(*) AS n FROM votes WHERE report_id = ? AND user_id = ?", [aliceReportId, BOB]);
    assert.equal(Number(rows[0].n), 1);
  });

  await t.test("report details payload: status, options, history, viewer flags", async () => {
    let r = await call("GET", `/resources/${lib}/reports`, { user: BOB });
    assert.equal(r.status, 200);
    assert.equal(r.body.viewer.loggedIn, true);
    assert.deepEqual(r.body.options, ["Quiet", "Moderate", "Crowded"]);
    assert.equal(r.body.reports.length, 2);
    const mine = r.body.reports.find(x => x.condition === "Crowded");
    assert.equal(mine.isMine, true);
    r = await call("GET", `/resources/${lib}/reports`);
    assert.equal(r.body.viewer.loggedIn, false);
    assert.equal((await call("GET", "/resources/99999/reports")).status, 404);
  });

  await t.test("report expiry: after 121 minutes the report stays in history but is excluded; no active report means Unknown", async () => {
    const cafe = ids["Central Cafeteria"];
    const created = await call("POST", `/resources/${cafe}/reports`, { user: ALICE, body: { condition: "Short wait" } });
    assert.equal(created.body.status.status, "Favorable");
    await pool.query("UPDATE reports SET created_at = CURRENT_TIMESTAMP - INTERVAL 121 MINUTE WHERE id = ?", [created.body.report.id]);
    const r = await call("GET", `/resources/${cafe}/reports`);
    assert.equal(r.body.status.status, "Unknown");
    assert.equal(r.body.status.activeReportCount, 0);
    assert.equal(r.body.reports.length, 1, "still in history");
    assert.equal(r.body.reports[0].isActive, false);
    assert.equal(r.body.reports[0].influence, "Expired");
    // 119 minutes is still active.
    await pool.query("UPDATE reports SET created_at = CURRENT_TIMESTAMP - INTERVAL 119 MINUTE WHERE id = ?", [created.body.report.id]);
    assert.equal((await call("GET", `/resources/${cafe}/status`)).body.status.status, "Favorable");
  });

  await t.test("newer report outweighs an older conflicting one (end to end)", async () => {
    const printer = ids["Printer P2"];
    await pool.query("DELETE FROM reports WHERE resource_id = ?", [printer]);
    const old = await call("POST", `/resources/${printer}/reports`, { user: ALICE, body: { condition: "Out of order" } });
    await pool.query("UPDATE reports SET created_at = CURRENT_TIMESTAMP - INTERVAL 80 MINUTE WHERE id = ?", [old.body.report.id]);
    const fresh = await call("POST", `/resources/${printer}/reports`, { user: BOB, body: { condition: "Working" } });
    assert.equal(fresh.body.status.status, "Favorable");
    assert.equal(fresh.body.status.estimatedCondition, "Working");
  });

  await t.test("moderated reports are hidden and excluded", async () => {
    const printer = ids["Printer P2"];
    await pool.query("UPDATE reports SET is_moderated = TRUE WHERE resource_id = ?", [printer]);
    const r = await call("GET", `/resources/${printer}/reports`);
    assert.equal(r.body.reports.length, 0);
    assert.equal(r.body.status.status, "Unknown");
    const [rows] = await pool.query("SELECT id FROM reports WHERE resource_id = ? LIMIT 1", [printer]);
    assert.equal((await call("PUT", `/reports/${rows[0].id}/vote`, { user: CAROL, body: { vote: "confirm" } })).status, 404);
  });

  await t.test("status endpoint lists every active resource and never calls Unknown favorable", async () => {
    const r = await call("GET", "/status");
    assert.equal(r.body.resources.length, 4, "inactive resource excluded");
    for (const item of r.body.resources) {
      if (item.activeReportCount === 0) assert.equal(item.status, "Unknown");
    }
  });

  await t.test("dashboard aggregates", async () => {
    await pool.query("UPDATE reports SET is_moderated = FALSE");
    const r = await call("GET", "/dashboard");
    assert.equal(r.status, 200);
    const d = r.body;
    assert.equal(d.activeResourceCount, 4);
    const [rows] = await pool.query(`SELECT COUNT(*) n FROM reports WHERE created_at >= (CURRENT_TIMESTAMP - INTERVAL 120 MINUTE)`);
    assert.equal(d.activeReportCount, Number(rows[0].n));
    assert.equal(d.conditionBreakdown.reduce((sum, x) => sum + x.count, 0), d.activeReportCount);
    assert.equal(Object.values(d.statusCounts).reduce((a, b) => a + b, 0), 4);
    assert.ok(d.resourcesWithRecentReports <= d.activeResourceCount);
    assert.equal(d.byCategory.length, 4);
    assert.ok(Array.isArray(d.favorableResources) && Array.isArray(d.unfavorableResources));
    // "A new report changes the dashboard summary."
    const before = d.activeReportCount;
    await pool.query("DELETE FROM reports WHERE user_id = ? AND resource_id = ?", [CAROL, lib]);
    assert.equal((await call("POST", `/resources/${lib}/reports`, { user: CAROL, body: { condition: "Moderate" } })).status, 201);
    assert.equal((await call("GET", "/dashboard")).body.activeReportCount, before + 1);
  });
});
