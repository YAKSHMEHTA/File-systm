const jwt = require('jsonwebtoken')

function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Sign in to continue.' })

  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
    req.user = { id: claims.sub, email: claims.email, role: claims.role }
    next()
  } catch {
    res.status(401).json({ error: 'Your session has expired. Sign in again.' })
  }
}

module.exports = { requireAuth }
