// DEVELOPMENT HELPER. Creates the tables in the database named in your .env and
// (optionally) adds fake test data. It never drops or deletes anything except
// previously added "[demo]" reports.
//
//   node backend/dev/setup-db.cjs                 create missing tables only
//   node backend/dev/setup-db.cjs --seed          + fake users/resources, only if those tables are empty
//   node backend/dev/setup-db.cjs --seed --demo   + demo reports and votes
//
// Fake users have a dummy password hash: they cannot log in, they only exist so
// reports and votes have an author.

const fs = require("node:fs");
const path = require("node:path");
const pool = require("../config/db.cjs");

const args = new Set(process.argv.slice(2));

// Turns a .sql file into single statements for the target database:
// drops comments and the CREATE DATABASE / USE lines.
function statementsFrom(file) {
  const sql = fs.readFileSync(path.join(__dirname, "../sql", file), "utf8")
    .split("\n").filter(line => !line.trim().startsWith("--")).join("\n")
    .replace(/CREATE DATABASE[^;]*;/gi, "").replace(/USE\s+\w+\s*;/gi, "");
  return sql.split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean);
}

async function main() {
  // One connection, because the demo file uses session variables (@u1, ...).
  const connection = await pool.getConnection();
  try {
    const [[{ db }]] = await connection.query("SELECT DATABASE() AS db");
    console.log(`Connected. Using database: ${db}`);

    for (const statement of statementsFrom("schema.sql")) await connection.query(statement);
    for (const statement of statementsFrom("password_reset.sql")) await connection.query(statement);
    console.log("Tables ready: users, resources, reports, votes, password_resets.");

    if (args.has("--seed")) {
      const [[{ n: users }]] = await connection.query("SELECT COUNT(*) AS n FROM users");
      const [[{ n: resources }]] = await connection.query("SELECT COUNT(*) AS n FROM resources");
      if (users === 0) {
        await connection.query(`INSERT INTO users (first_name,last_name,email,password_hash,is_email_verified) VALUES
          ('Alice','Adams','alice@test.local','x',1),('Bob','Brown','bob@test.local','x',1),
          ('Carol','Clark','carol@test.local','x',1),('Dan','Diaz','dan@test.local','x',1)`);
        console.log("Added 4 fake users.");
      } else console.log(`Users table already has ${users} row(s): left untouched.`);
      if (resources === 0) {
        const names = {
          "Study area": ["Main Library", "Engineering Lounge", "Atrium Study Space"],
          "Computer lab": ["Computer Lab A", "Computer Lab B", "Design Lab"],
          Printer: ["Library Printer P2", "West Printer 03", "Student Center Printer"],
          Cafeteria: ["Central Cafeteria", "Courtyard Cafe", "Science Cafe"]
        };
        for (const [category, list] of Object.entries(names)) {
          for (const name of list) {
            await connection.query("INSERT INTO resources (name,building,category,is_active) VALUES (?,?,?,1)", [name, "Campus", category]);
          }
        }
        console.log("Added 12 fake resources.");
      } else console.log(`Resources table already has ${resources} row(s): left untouched.`);
    }

    if (args.has("--demo")) {
      for (const statement of statementsFrom("demo_reports.sql")) await connection.query(statement);
      const [[{ n }]] = await connection.query("SELECT COUNT(*) AS n FROM reports WHERE comment LIKE '%[demo]'");
      console.log(`Demo reports in place: ${n}.`);
    }
    console.log("Done.");
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch(error => { console.error("Setup failed:", error.message); process.exit(1); });
