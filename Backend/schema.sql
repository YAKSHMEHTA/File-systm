CREATE DATABASE IF NOT EXISTS folio_files
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE folio_files;

CREATE TABLE IF NOT EXISTS files (
  id CHAR(36) NOT NULL PRIMARY KEY,
  parent_id CHAR(36) NULL,
  name VARCHAR(180) NOT NULL,
  kind ENUM('file', 'folder') NOT NULL,
  extension VARCHAR(16) NULL,
  mime_type VARCHAR(255) NULL,
  size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_key VARCHAR(100) NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  INDEX idx_files_parent_active (parent_id, deleted_at, kind, updated_at),
  CONSTRAINT fk_files_parent FOREIGN KEY (parent_id) REFERENCES files(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;
