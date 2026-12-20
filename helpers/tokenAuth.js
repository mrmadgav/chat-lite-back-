const jwt = require('jsonwebtoken');
const { findUserById } = require('../services/userService/userService');

async function verifyToken(req, res, next) {
  const header = req.get('Authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ msg: 'No token, authorization denied' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await findUserById(payload.sub || payload.userId);
    if (!user) return res.status(401).json({ msg: 'Token is not valid' });
    req.user = user;
    req.token = token;
    next();
  } catch (_) { res.status(401).json({ msg: 'Token is not valid' }); }
}
module.exports = { verifyToken };
