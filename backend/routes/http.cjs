// Small shared helpers for Member 2's routes.
const { ApiError } = require("../services/statusService.cjs");

function parseId(value) {
  return /^\d{1,10}$/.test(String(value)) ? Number(value) : null;
}

// Wraps an async handler so thrown errors reach sendError (Express 5 also does
// this natively; the wrapper keeps behaviour identical on Express 4).
const handle = fn => (req, res) => {
  Promise.resolve(fn(req, res)).catch(error => sendError(res, error));
};

function sendError(res, error) {
  if (error instanceof ApiError) {
    return res.status(error.status).json({ error: error.message, code: error.code, ...error.extra });
  }
  console.error("Unexpected reporting error:", error);
  return res.status(500).json({ error: "Something went wrong. Please try again.", code: "SERVER_ERROR" });
}

function noStore(res) {
  res.set("Cache-Control", "no-store");
}

module.exports = { parseId, handle, sendError, noStore, ApiError };
