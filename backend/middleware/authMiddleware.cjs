const { getUserById } = require("../services/userService.cjs");

async function attachCurrentUser(req, res, next) {
  try {
    req.currentUser = null;
    if (!req.userId) return next();

    const user = await getUserById(req.userId);
    if (!user || !user.is_email_verified) {
      if (typeof res.clearSessionUser === "function") {
        res.clearSessionUser();
      }
      return next();
    }

    req.currentUser = {
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      isAdmin: Boolean(user.is_admin),
      isEmailVerified: Boolean(user.is_email_verified)
    };
    return next();
  } catch (err) {
    console.error("Attach current user error:", err);
    return res.status(500).json({ message: "Unable to verify session." });
  }
}

function requireAuth(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({
      code: "unauthenticated",
      message: "Authentication is required."
    });
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({
      code: "unauthenticated",
      message: "Authentication is required."
    });
  }
  if (!req.currentUser.isAdmin) {
    return res.status(403).json({
      code: "forbidden",
      message: "Administrator privileges are required for this action."
    });
  }
  return next();
}

module.exports = {
  attachCurrentUser,
  requireAuth,
  requireAdmin
};