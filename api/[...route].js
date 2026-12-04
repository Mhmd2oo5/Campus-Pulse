const app = require("../backend/server.cjs");

module.exports = (req, res) => {
  return app(req, res);
};