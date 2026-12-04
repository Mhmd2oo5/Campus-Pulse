const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");

if (!process.env.DB_HOST) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
}

const caPath = path.join(__dirname, "ca.pem");
const caCert = fs.existsSync(caPath) ? fs.readFileSync(caPath, "utf8") : null;

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: caCert
    ? {
        ca: caCert,
        rejectUnauthorized: true
      }
    : {
        rejectUnauthorized: true
      },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: 10000,
  maxIdle: 5,
  idleTimeout: 60000
});

module.exports = pool;