const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");

if (!process.env.DB_HOST) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
}

const caPath = path.join(__dirname, "ca.pem");
const envCert = process.env.DB_CA_CERT
  ? process.env.DB_CA_CERT.replace(/\\n/g, "\n")
  : null;
const caCert = envCert || (fs.existsSync(caPath) ? fs.readFileSync(caPath, "utf8") : null);

if (!caCert) {
  throw new Error("Missing MySQL CA certificate: set DB_CA_CERT or provide backend/config/ca.pem");
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: {
    ca: caCert,
    rejectUnauthorized: true
  },
  waitForConnections: true,
  connectionLimit: process.env.VERCEL ? 3 : 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: 10000,
  maxIdle: 2,
  idleTimeout: 60000
});

module.exports = pool;