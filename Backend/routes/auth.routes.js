const crypto = require('node:crypto')
const express = require('express')
const rateLimit = require('express-rate-limit')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { pool } = require('../config/database')
const { requireAuth } = require('../middleware/require-auth')

const router = express.Router()
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' },
})

function cleanUser(row) {
  return { id: row.id, email: row.email, name: row.display_name, role: row.role }
}

function issueToken(user) {
  return jwt.sign(
    { email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { subject: user.id, algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '12h' },
  )
}

router.post('/register', authLimiter, async (req, res, next) => {
  const name = String(req.body?.name || '').trim()
  const email = String(req.body?.email || '').trim().toLowerCase()
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Name must be 2–80 characters.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' })
  if (password.length < 12 || password.length > 128) return res.status(400).json({ error: 'Password must be 12–128 characters.' })

  try {
    const id = crypto.randomUUID()
    const passwordHash = await bcrypt.hash(password, 12)
    await pool.execute(
      'INSERT INTO users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)',
      [id, email, name, passwordHash],
    )
    const user = { id, email, display_name: name, role: 'user' }
    res.status(201).json({ token: issueToken(user), user: cleanUser(user) })
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account with that email already exists.' })
    next(error)
  }
})

router.post('/login', authLimiter, async (req, res, next) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  if (!email || !password || email.length > 254 || password.length > 128) {
    return res.status(401).json({ error: 'Email or password is incorrect.' })
  }

  try {
    const [rows] = await pool.execute(
      'SELECT id, email, display_name, password_hash, role FROM users WHERE email = ? LIMIT 1',
      [email],
    )
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' })
    }
    const user = cleanUser(rows[0])
    res.json({ token: issueToken(user), user })
  } catch (error) { next(error) }
})

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.execute('SELECT id, email, display_name, role FROM users WHERE id = ? LIMIT 1', [req.user.id])
    if (!rows.length) return res.status(401).json({ error: 'Account no longer exists.' })
    res.json({ user: cleanUser(rows[0]) })
  } catch (error) { next(error) }
})

module.exports = router
