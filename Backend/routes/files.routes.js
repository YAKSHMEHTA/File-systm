const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const multer = require("multer");
const { pool, synchronize } = require("../config/database");
const { storageRoot } = require("../config/storage");
const { requireAuth } = require("../middleware/require-auth");

const router = express.Router();
const upload = multer({
	storage: multer.diskStorage({
		destination: (_req, _file, callback) => callback(null, storageRoot),
		filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
	}),
	limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 50 * 1024 * 1024), files: 1 },
});

async function removeIncompleteUpload(filePath) {
	try {
		await fs.promises.unlink(filePath);
	} catch (error) {
		if (error.code !== "ENOENT") console.error("Could not remove incomplete upload:", error);
	}
}

router.use(requireAuth);

function publicFile(row) {
	return {
		id: row.id,
		name: row.name,
		kind: row.kind,
		extension: row.extension,
		mime_type: row.mime_type,
		size_bytes: Number(row.size_bytes || 0),
		parent_id: row.parent_id,
		child_count: Number(row.child_count || 0),
		version: row.version,
		created_at: row.created_at,
		updated_at: row.updated_at,
	};
}

const fileSelect = `SELECT f.id, f.name, f.kind, f.extension, f.mime_type, f.size_bytes,
  f.parent_id, f.version, f.created_at, f.updated_at,
  (SELECT COUNT(*) FROM files child WHERE child.parent_id = f.id
    AND child.owner_id = f.owner_id AND child.deleted_at IS NULL) AS child_count
  FROM files f`;

router.get("/stats", async (req, res, next) => {
	try {
		const [[stats], [trash], [folders]] = await Promise.all([
			pool.execute(
				`SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS used_bytes
				 FROM files WHERE owner_id = ? AND kind = 'file' AND deleted_at IS NULL`,
				[req.user.id],
			),
			pool.execute(
				"SELECT COUNT(*) AS trash_count FROM files WHERE owner_id = ? AND deleted_at IS NOT NULL",
				[req.user.id],
			),
			pool.execute(
				"SELECT COUNT(*) AS folder_count FROM files WHERE owner_id = ? AND kind = 'folder' AND deleted_at IS NULL",
				[req.user.id],
			),
		]);
		const quotaBytes = Number(process.env.STORAGE_QUOTA_BYTES || 10 * 1024 * 1024 * 1024);
		const usedBytes = Number(stats[0].used_bytes || 0);
		res.json({
			file_count: Number(stats[0].file_count || 0),
			folder_count: Number(folders[0].folder_count || 0),
			trash_count: Number(trash[0].trash_count || 0),
			used_bytes: usedBytes,
			quota_bytes: quotaBytes,
			remaining_bytes: Math.max(quotaBytes - usedBytes, 0),
		});
	} catch (error) {
		next(error);
	}
});

router.get("/search", async (req, res, next) => {
	const query = String(req.query.q || "").trim().slice(0, 180);
	if (!query) return res.json([]);
	try {
		const [rows] = await pool.execute(
			`${fileSelect} WHERE f.owner_id = ? AND f.deleted_at IS NULL
			 AND (f.name LIKE ? OR f.extension LIKE ? OR f.mime_type LIKE ?)
			 ORDER BY f.kind = 'folder' DESC, f.updated_at DESC LIMIT 100`,
			[req.user.id, `%${query}%`, `%${query}%`, `%${query}%`],
		);
		res.json(rows.map(publicFile));
	} catch (error) {
		next(error);
	}
});

router.get("/folders", async (req, res, next) => {
	try {
		const [rows] = await pool.execute(
			"SELECT id, name, parent_id FROM files WHERE owner_id = ? AND kind = 'folder' AND deleted_at IS NULL ORDER BY name ASC",
			[req.user.id],
		);
		const byId = new Map(rows.map((folder) => [folder.id, folder]));
		const labels = new Map();
		function labelFor(folder, visited = new Set()) {
			if (labels.has(folder.id)) return labels.get(folder.id);
			if (visited.has(folder.id)) return folder.name;
			visited.add(folder.id);
			const parent = folder.parent_id ? byId.get(folder.parent_id) : null;
			const label = parent ? `${labelFor(parent, visited)} / ${folder.name}` : folder.name;
			labels.set(folder.id, label);
			return label;
		}
		res.json(rows.map((folder) => ({ ...folder, path_label: labelFor(folder) })));
	} catch (error) {
		next(error);
	}
});

router.get("/trash", async (req, res, next) => {
	try {
		const [rows] = await pool.execute(
			`${fileSelect} WHERE f.owner_id = ? AND f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC, f.name ASC`,
			[req.user.id],
		);
		res.json(rows.map(publicFile));
	} catch (error) {
		next(error);
	}
});

async function lockParent(connection, parentId, ownerId) {
	if (!parentId) return null;
	const [rows] = await connection.execute("SELECT id, kind FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL FOR UPDATE", [
		parentId,
		ownerId,
	]);
	if (!rows.length) return { status: 404, error: "Parent folder not found." };
	if (rows[0].kind !== "folder") return { status: 400, error: "The parent must be a folder." };
	return null;
}

router.get("/", async (req, res, next) => {
	try {
		const parentId = req.query.parentId || null;
		if (parentId) {
			const [parent] = await pool.execute("SELECT id, kind FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", [
				parentId,
				req.user.id,
			]);
			if (!parent.length) return res.status(404).json({ error: "Folder not found." });
			if (parent[0].kind !== "folder") return res.status(400).json({ error: "The parent must be a folder." });
		}
		const [rows] = await pool.execute(
			`${fileSelect} WHERE f.owner_id = ? AND f.deleted_at IS NULL AND f.parent_id <=> ? ORDER BY f.kind = 'folder' DESC, f.name ASC`,
			[req.user.id, parentId],
		);
		res.json(rows.map(publicFile));
	} catch (error) {
		next(error);
	}
});

router.post("/folders", async (req, res, next) => {
	const name = String(req.body?.name || "").trim();
	const parentId = req.body?.parentId || null;
	if (!name || name.length > 180) return res.status(400).json({ error: "Folder name must be 1–180 characters." });

	try {
		const id = crypto.randomUUID();
		await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const parentError = await lockParent(connection, parentId, req.user.id);
				if (parentError) {
					await connection.rollback();
					return parentError;
				}
				await connection.execute(
					"INSERT INTO files (id, owner_id, parent_id, name, kind, size_bytes) VALUES (?, ?, ?, ?, 'folder', 0)",
					[id, req.user.id, parentId, name],
				);
				await connection.commit();
				return null;
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		}).then((failure) => {
			if (failure) throw Object.assign(new Error(failure.error), { status: failure.status });
		});

		const [rows] = await pool.execute(`${fileSelect} WHERE f.id = ? AND f.owner_id = ?`, [id, req.user.id]);
		res.status(201).json(publicFile(rows[0]));
	} catch (error) {
		next(error);
	}
});

router.post("/upload", upload.single("file"), async (req, res, next) => {
	if (!req.file) return res.status(400).json({ error: "Choose a file to upload." });
	const id = crypto.randomUUID();
	const originalName = path
		.basename(req.file.originalname)
		.replace(/[\u0000-\u001f]/g, "")
		.slice(0, 180);
	const extension = path.extname(originalName).slice(0, 16).toLowerCase() || null;
	const parentId = req.body?.parentId || null;
	try {
		const failure = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const parentError = await lockParent(connection, parentId, req.user.id);
				if (parentError) {
					await connection.rollback();
					return parentError;
				}
				await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
				const [[usage]] = await connection.execute(
					"SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes FROM files WHERE owner_id = ? AND kind = 'file' AND deleted_at IS NULL",
					[req.user.id],
				);
				const quotaBytes = Number(process.env.STORAGE_QUOTA_BYTES || 10 * 1024 * 1024 * 1024);
				if (Number(usage.used_bytes || 0) + req.file.size > quotaBytes) {
					await connection.rollback();
					return { status: 413, error: "The upload exceeds your storage quota." };
				}
				await connection.execute(
					"INSERT INTO files (id, owner_id, parent_id, name, kind, extension, mime_type, size_bytes, storage_key) VALUES (?, ?, ?, ?, 'file', ?, ?, ?, ?)",
					[
						id,
						req.user.id,
						parentId,
						originalName || "unnamed-file",
						extension,
						req.file.mimetype,
						req.file.size,
						req.file.filename,
					],
				);
				await connection.commit();
				return null;
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});
		if (failure) {
			await removeIncompleteUpload(req.file.path);
			return res.status(failure.status).json({ error: failure.error });
		}
		const [rows] = await pool.execute(`${fileSelect} WHERE f.id = ? AND f.owner_id = ?`, [id, req.user.id]);
		res.status(201).json(publicFile(rows[0]));
	} catch (error) {
		await removeIncompleteUpload(req.file.path);
		next(error);
	}
});

router.patch("/:id", async (req, res, next) => {
	const name = String(req.body?.name || "").trim();
	if (!name || name.length > 180) return res.status(400).json({ error: "Name must be 1–180 characters." });
	try {
		const outcome = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const [rows] = await connection.execute(
					"SELECT id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL FOR UPDATE",
					[req.params.id, req.user.id],
				);
				if (!rows.length) {
					await connection.rollback();
					return false;
				}
				await connection.execute("UPDATE files SET name = ?, version = version + 1 WHERE id = ? AND owner_id = ?", [
					name,
					req.params.id,
					req.user.id,
				]);
				await connection.commit();
				return true;
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});
		if (!outcome) return res.status(404).json({ error: "File not found." });
		const [rows] = await pool.execute(`${fileSelect} WHERE f.id = ? AND f.owner_id = ?`, [req.params.id, req.user.id]);
		res.json(publicFile(rows[0]));
	} catch (error) {
		next(error);
	}
});

router.patch("/:id/move", async (req, res, next) => {
	const parentId = req.body?.parentId || null;
	try {
		const outcome = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const [itemRows] = await connection.execute(
					"SELECT id, kind, parent_id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL FOR UPDATE",
					[req.params.id, req.user.id],
				);
				if (!itemRows.length) {
					await connection.rollback();
					return { status: 404, error: "File not found." };
				}
				const item = itemRows[0];
				const parentError = await lockParent(connection, parentId, req.user.id);
				if (parentError) {
					await connection.rollback();
					return parentError;
				}
				if (item.parent_id === parentId) {
					await connection.rollback();
					return { status: 200, unchanged: true };
				}
				if (item.kind === "folder" && parentId) {
					const visited = new Set();
					let ancestorId = parentId;
					while (ancestorId && !visited.has(ancestorId)) {
						if (ancestorId === item.id) {
							await connection.rollback();
							return { status: 400, error: "A folder cannot be moved inside itself." };
						}
						visited.add(ancestorId);
						const [ancestor] = await connection.execute(
							"SELECT parent_id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL",
							[ancestorId, req.user.id],
						);
						ancestorId = ancestor[0]?.parent_id || null;
					}
				}
				await connection.execute("UPDATE files SET parent_id = ?, version = version + 1 WHERE id = ? AND owner_id = ?", [
					parentId,
					req.params.id,
					req.user.id,
				]);
				await connection.commit();
				return { status: 200 };
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});

		if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
		const [rows] = await pool.execute(`${fileSelect} WHERE f.id = ? AND f.owner_id = ?`, [req.params.id, req.user.id]);
		res.json(publicFile(rows[0]));
	} catch (error) {
		next(error);
	}
});

router.patch("/:id/restore", async (req, res, next) => {
	try {
		const outcome = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const [root] = await connection.execute(
					"SELECT id, parent_id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL FOR UPDATE",
					[req.params.id, req.user.id],
				);
				if (!root.length) {
					await connection.rollback();
					return false;
				}

				const rootId = root[0].id;
				const restoreIds = new Set([rootId]);
				let parentId = root[0].parent_id;
				while (parentId) {
					const [parent] = await connection.execute(
						"SELECT id, parent_id FROM files WHERE id = ? AND owner_id = ? FOR UPDATE",
						[parentId, req.user.id],
					);
					if (!parent.length) break;
					restoreIds.add(parent[0].id);
					parentId = parent[0].parent_id;
				}

				let frontier = [rootId];
				while (frontier.length) {
					const placeholders = frontier.map(() => "?").join(",");
					const [children] = await connection.execute(
						`SELECT id FROM files WHERE owner_id = ? AND parent_id IN (${placeholders}) AND deleted_at IS NOT NULL FOR UPDATE`,
						[req.user.id, ...frontier],
				);
					frontier = children.map((row) => row.id).filter((id) => !restoreIds.has(id));
					frontier.forEach((id) => restoreIds.add(id));
				}

				const ids = [...restoreIds];
				for (let start = 0; start < ids.length; start += 400) {
					const batch = ids.slice(start, start + 400);
					const placeholders = batch.map(() => "?").join(",");
					await connection.execute(
						`UPDATE files SET deleted_at = NULL, version = version + 1 WHERE owner_id = ? AND id IN (${placeholders})`,
						[req.user.id, ...batch],
					);
				}
				await connection.commit();
				return rootId;
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});
		if (!outcome) return res.status(404).json({ error: "Trashed item not found." });
		const [rows] = await pool.execute(`${fileSelect} WHERE f.id = ? AND f.owner_id = ?`, [outcome, req.user.id]);
		res.json(publicFile(rows[0]));
	} catch (error) {
		next(error);
	}
});

router.get("/:id/download", async (req, res, next) => {
	try {
		const [rows] = await pool.execute(
			"SELECT name, storage_key FROM files WHERE id = ? AND owner_id = ? AND kind = 'file' AND deleted_at IS NULL",
			[req.params.id, req.user.id],
		);
		if (!rows.length || !rows[0].storage_key) return res.status(404).json({ error: "File not found." });
		const filePath = path.join(storageRoot, path.basename(rows[0].storage_key));
		res.download(filePath, rows[0].name, (error) => {
			if (error && !res.headersSent) next(error);
		});
	} catch (error) {
		next(error);
	}
});

router.delete("/:id", async (req, res, next) => {
	try {
		const outcome = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const [root] = await connection.execute(
					"SELECT id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NULL FOR UPDATE",
					[req.params.id, req.user.id],
				);
				if (!root.length) {
					await connection.rollback();
					return false;
				}

				const allIds = [req.params.id];
				let frontier = [req.params.id];
				while (frontier.length) {
					const children = [];
					for (let start = 0; start < frontier.length; start += 400) {
						const batch = frontier.slice(start, start + 400);
						const placeholders = batch.map(() => "?").join(",");
						const [rows] = await connection.execute(
							`SELECT id FROM files WHERE owner_id = ? AND deleted_at IS NULL AND parent_id IN (${placeholders}) FOR UPDATE`,
							[req.user.id, ...batch],
						);
						children.push(...rows.map((row) => row.id));
					}
					allIds.push(...children);
					frontier = children;
				}
				for (let start = 0; start < allIds.length; start += 400) {
					const batch = allIds.slice(start, start + 400);
					const placeholders = batch.map(() => "?").join(",");
					await connection.execute(
						`UPDATE files SET deleted_at = CURRENT_TIMESTAMP, version = version + 1 WHERE owner_id = ? AND id IN (${placeholders}) AND deleted_at IS NULL`,
						[req.user.id, ...batch],
					);
				}
				await connection.commit();
				return true;
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});
		if (!outcome) return res.status(404).json({ error: "File not found." });
		res.status(204).end();
	} catch (error) {
		next(error);
	}
});

router.delete("/:id/permanent", async (req, res, next) => {
	try {
		const outcome = await synchronize(async () => {
			const connection = await pool.getConnection();
			try {
				await connection.beginTransaction();
				const [root] = await connection.execute(
					"SELECT id FROM files WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL FOR UPDATE",
					[req.params.id, req.user.id],
				);
				if (!root.length) {
					await connection.rollback();
					return { found: false, storageKeys: [] };
				}

				const allIds = [req.params.id];
				const storageKeys = [];
				let frontier = [req.params.id];
				while (frontier.length) {
					const placeholders = frontier.map(() => "?").join(",");
					const [rows] = await connection.execute(
						`SELECT id, storage_key FROM files WHERE owner_id = ? AND parent_id IN (${placeholders}) FOR UPDATE`,
						[req.user.id, ...frontier],
					);
					for (const row of rows) {
						allIds.push(row.id);
						if (row.storage_key) storageKeys.push(row.storage_key);
					}
					frontier = rows.map((row) => row.id);
				}

				const [rootRow] = await connection.execute(
					"SELECT storage_key FROM files WHERE id = ? AND owner_id = ?",
					[req.params.id, req.user.id],
				);
				if (rootRow[0]?.storage_key) storageKeys.push(rootRow[0].storage_key);

				const deleteIds = [...allIds].reverse();
				for (let start = 0; start < deleteIds.length; start += 400) {
					const batch = deleteIds.slice(start, start + 400);
					const placeholders = batch.map(() => "?").join(",");
					await connection.execute(`DELETE FROM files WHERE owner_id = ? AND id IN (${placeholders})`, [req.user.id, ...batch]);
				}
				await connection.commit();
				return { found: true, storageKeys };
			} catch (error) {
				await connection.rollback();
				throw error;
			} finally {
				connection.release();
			}
		});
		if (!outcome.found) return res.status(404).json({ error: "Trashed item not found." });
		await Promise.all(
			outcome.storageKeys.map((key) =>
				fs.promises.unlink(path.join(storageRoot, path.basename(key))).catch((error) => {
					if (error.code !== "ENOENT") console.error("Could not remove stored file:", error);
				}),
			),
		);
		res.status(204).end();
	} catch (error) {
		next(error);
	}
});

module.exports = { router, upload };
