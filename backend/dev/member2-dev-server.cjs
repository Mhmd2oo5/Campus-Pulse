// DEVELOPMENT ONLY. Lets Member 2's part run on its own (static pages + reporting
// API + a fake login) before Member 1's real server.js and authentication exist.
// Do NOT deploy this. The real app should mount the router instead:
//     app.use("/api", require("./backend/routes/reporting.cjs"));
//
//   npm i            (express, express-session are already in package.json)
//   node backend/dev/member2-dev-server.cjs
//   open http://localhost:3000/dashboard.html
//   fake login:  http://localhost:3000/api/dev/login/2   (user id 2; /api/dev/logout to sign out)

require("dotenv").config();
const path = require("node:path");
const express = require("express");
const session = require("express-session");

if (process.env.NODE_ENV === "production") {
  throw new Error("member2-dev-server.cjs must not run in production.");
}

const app = express();
app.use(session({ secret: "dev-only-secret", resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: "lax" } }));

app.get("/api/dev/login/:id", (req, res) => {
  req.session.user = { id: Number(req.params.id), isAdmin: false };
  res.json({ ok: true, signedInAs: req.session.user });
});
app.get("/api/dev/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.use("/api", require("../routes/reporting.cjs"));
app.use(express.static(path.join(__dirname, "../../public")));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Member 2 dev server: http://localhost:${port}/dashboard.html`));
