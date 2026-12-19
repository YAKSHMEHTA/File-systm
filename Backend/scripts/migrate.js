require('dotenv').config()

const { pool } = require('../config/database')

async function migrate() {
  await pool.execute(`CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    display_name VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`)

  const [columns] = await pool.execute('SHOW COLUMNS FROM files')
  if (!columns.some((column) => column.Field === 'owner_id')) {
    // Nullable during upgrade to avoid assigning pre-auth records to a random user.
    await pool.execute('ALTER TABLE files ADD COLUMN owner_id CHAR(36) NULL AFTER id')
  }

  const [indexes] = await pool.execute('SHOW INDEX FROM files')
  if (!indexes.some((index) => index.Key_name === 'idx_files_owner_parent_active')) {
    await pool.execute('ALTER TABLE files ADD INDEX idx_files_owner_parent_active (owner_id, parent_id, deleted_at, kind, updated_at)')
  }

  const [constraints] = await pool.execute(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'files'
      AND COLUMN_NAME = 'owner_id' AND REFERENCED_TABLE_NAME = 'users'`,
  )
  if (!constraints.length) {
    await pool.execute('ALTER TABLE files ADD CONSTRAINT fk_files_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE')
  }

  const [orphaned] = await pool.execute('SELECT COUNT(*) AS count FROM files WHERE owner_id IS NULL')
  console.log(`Auth schema is ready. ${Number(orphaned[0].count)} pre-auth file record(s) remain unassigned.`)
}

migrate()
  .catch((error) => {
    console.error(`Migration failed (${error.code || error.name}): ${error.message}`)
    process.exitCode = 1
  })
  .finally(() => pool.end())
