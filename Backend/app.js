require('dotenv').config()

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')
const cors = require('cors')
const multer = require('multer')
const mysql = require('mysql2/promise')

const app = express()
const port = Number(process.env.PORT || 4000)
const configuredStoragePath = process.env.FILE_STORAGE_PATH || path.join(__dirname, 'storage')
const storagePath = configuredStoragePath.startsWith('~/')
  ? path.join(os.homedir(), configuredStoragePath.slice(2))
  : configuredStoragePath
const storageRoot = path.resolve(storagePath)
fs.mkdirSync(storageRoot, { recursive: true })

const databaseSsl = process.env.DB_SSL === 'true'
  ? {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA ? { ca: fs.readFileSync(path.resolve(process.env.DB_SSL_CA), 'utf8') } : {}),
    }
  : undefined

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'folio_files',
  ...(databaseSsl ? { ssl: databaseSsl } : {}),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
})

// Serialize writes in this Node process. Database transactions and row locks
// provide the cross-process protection when the API runs on multiple workers.
let writeQueue = Promise.resolve()
function synchronize(operation) {
  const result = writeQueue.then(operation)
  writeQueue = result.catch(() => {})
  return result
}

app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173' }))
app.use(express.json({ limit: '1mb' }))
app.use('/storage', express.static(storageRoot, { fallthrough: false, index: false }))

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, storageRoot),
    filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
  }),
  limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 50 * 1024 * 1024), files: 1 },
})

function publicFile(row) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    extension: row.extension,
    mime_type: row.mime_type,
    size_bytes: Number(row.size_bytes || 0),
    parent_id: row.parent_id,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'connected' }) }
  catch (error) { res.status(503).json({ status: 'error', message: 'MySQL is unavailable' }) }
})

app.get('/api/files', async (req, res, next) => {
  try {
    const parentId = req.query.parentId || null
    const [rows] = await pool.execute(
      'SELECT id, name, kind, extension, mime_type, size_bytes, parent_id, version, created_at, updated_at FROM files WHERE deleted_at IS NULL AND parent_id <=> ? ORDER BY kind = \'folder\' DESC, updated_at DESC',
      [parentId],
    )
    res.json(rows.map(publicFile))
  } catch (error) { next(error) }
})

app.post('/api/folders', async (req, res, next) => {
  const name = String(req.body?.name || '').trim()
  if (!name || name.length > 180) return res.status(400).json({ error: 'Folder name must be 1–180 characters.' })
  try {
    const id = crypto.randomUUID()
    await synchronize(async () => {
      await pool.execute('INSERT INTO files (id, name, kind, size_bytes) VALUES (?, ?, \'folder\', 0)', [id, name])
    })
    const [rows] = await pool.execute('SELECT id, name, kind, extension, mime_type, size_bytes, parent_id, version, created_at, updated_at FROM files WHERE id = ?', [id])
    res.status(201).json(publicFile(rows[0]))
  } catch (error) { next(error) }
})

app.post('/api/files/upload', upload.single('file'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' })
  const id = crypto.randomUUID()
  const originalName = path.basename(req.file.originalname).slice(0, 180)
  const extension = path.extname(originalName).slice(0, 16).toLowerCase() || null
  try {
    await synchronize(async () => {
      await pool.execute(
        'INSERT INTO files (id, name, kind, extension, mime_type, size_bytes, storage_key) VALUES (?, ?, \'file\', ?, ?, ?, ?)',
        [id, originalName, extension, req.file.mimetype, req.file.size, req.file.filename],
      )
    })
    const [rows] = await pool.execute('SELECT id, name, kind, extension, mime_type, size_bytes, parent_id, version, created_at, updated_at FROM files WHERE id = ?', [id])
    res.status(201).json(publicFile(rows[0]))
  } catch (error) {
    await fs.promises.unlink(req.file.path).catch(() => {})
    next(error)
  }
})

app.patch('/api/files/:id', async (req, res, next) => {
  const name = String(req.body?.name || '').trim()
  if (!name || name.length > 180) return res.status(400).json({ error: 'Name must be 1–180 characters.' })
  try {
    const updated = await synchronize(async () => {
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.execute('SELECT id FROM files WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [req.params.id])
        if (!rows.length) { await connection.rollback(); return false }
        await connection.execute('UPDATE files SET name = ?, version = version + 1 WHERE id = ?', [name, req.params.id])
        await connection.commit()
        return true
      } catch (error) { await connection.rollback(); throw error }
      finally { connection.release() }
    })
    if (!updated) return res.status(404).json({ error: 'File not found.' })
    const [rows] = await pool.execute('SELECT id, name, kind, extension, mime_type, size_bytes, parent_id, version, created_at, updated_at FROM files WHERE id = ?', [req.params.id])
    res.json(publicFile(rows[0]))
  } catch (error) { next(error) }
})

app.delete('/api/files/:id', async (req, res, next) => {
  try {
    const [result] = await synchronize(() => pool.execute('UPDATE files SET deleted_at = CURRENT_TIMESTAMP, version = version + 1 WHERE id = ? AND deleted_at IS NULL', [req.params.id]))
    if (!result.affectedRows) return res.status(404).json({ error: 'File not found.' })
    res.status(204).end()
  } catch (error) { next(error) }
})

app.use((error, _req, res, _next) => {
  console.error(error)
  if (error instanceof multer.MulterError) return res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the upload size limit.' : error.message })
  res.status(500).json({ error: 'The file operation could not be completed.' })
})

app.listen(port, () => console.log(`Folio API listening at http://localhost:${port}`))
