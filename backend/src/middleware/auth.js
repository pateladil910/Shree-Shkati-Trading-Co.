import jwt from 'jsonwebtoken';

export function signAuthToken(user, config) {
  return jwt.sign(
    {
      sub: String(user.id),
      username: user.username,
      fullName: user.full_name,
      role: user.role
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn || '12h' }
  );
}

export function requireAuth(config) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required. Please log in.'
      });
    }

    try {
      const payload = jwt.verify(match[1], config.jwtSecret);
      req.user = {
        id: Number(payload.sub),
        username: payload.username,
        fullName: payload.fullName,
        role: payload.role
      };
      return next();
    } catch {
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Your session has expired or is invalid. Please log in again.'
      });
    }
  };
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required.'
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`
      });
    }
    return next();
  };
}
