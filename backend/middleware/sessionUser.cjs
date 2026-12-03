// Reads the logged-in user for Member 2's routes (reports, votes).
//
// The real app (backend/server.cjs + authMiddleware.cjs) signs a cookie and sets
//   req.userId       - id from a valid cookie
//   req.currentUser  - { id, isAdmin, ... } for a VERIFIED user, or null
// If req.currentUser exists (even as null) it is the only source of truth, so an
// unverified or deleted user is treated as signed out.
// The fallbacks (req.session...) exist only for the dev server and the tests.

function getSessionUser(req) {
  if (Object.prototype.hasOwnProperty.call(req, "currentUser")) {
    const user = req.currentUser;
    const id = Number(user?.id);
    if (!user || !Number.isInteger(id) || id <= 0) return null;
    return { id, isAdmin: Boolean(user.isAdmin) };
  }

  const session = req.session;
  const user = session?.user || null;
  const id = Number(user?.id ?? session?.userId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { id, isAdmin: Boolean(user?.isAdmin ?? session?.isAdmin) };
}

function requireLogin(req, res, next) {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: "Please sign in to continue.", code: "AUTH_REQUIRED" });
  }
  req.user = user;
  return next();
}

module.exports = { getSessionUser, requireLogin };
