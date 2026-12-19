const fs = require('node:fs')
const path = require('node:path')
const mysql = require('mysql2/promise')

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

// A process-local mutex protects single-worker mutations. Transactions and
// row locks in route handlers protect writes across multiple Node processes.
let writeQueue = Promise.resolve()
function synchronize(operation) {
  const result = writeQueue.then(operation)
  writeQueue = result.catch(() => {})
  return result
}

module.exports = { pool, synchronize }
