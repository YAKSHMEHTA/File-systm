# Folio file manager

A starter file management system built with React, Express, Node.js, and MySQL. “MERN with MySQL” here means the MongoDB layer is replaced by MySQL; the rest of the JavaScript stack stays in place.

## Run locally

1. Create the schema: `mysql -u root -p < Backend/schema.sql`
2. Copy `Backend/.env.example` to `Backend/.env` and set your MySQL credentials.
3. Generate a random `JWT_SECRET` (at least 32 characters) and set it in `Backend/.env`.
4. Apply the additive auth migration: `cd Backend && npm install && npm run migrate`
5. Start the API: `npm run dev`
6. In another terminal, start React: `cd Frontend && npm install && npm run dev`
7. Open the Vite URL, usually `http://localhost:5173`, then create an account.

Folio now requires an account to access files. Uploads are limited to 50 MB by default and stored under `Backend/storage` (configurable with `FILE_STORAGE_PATH`).

## Authentication and authorization

- Passwords are hashed with bcrypt; passwords have a 12-character minimum.
- Sign-in issues a 12-hour JWT. Set a unique `JWT_SECRET`; tokens are sent as bearer tokens.
- Auth endpoints are rate limited. Public registration always creates a regular user.
- Every file and folder query is scoped to the authenticated user's ID. Parent folders are checked for ownership before children can be created or uploaded. Move operations reject folder cycles.
- Existing files with no owner are claimed by the first account created after the migration. The migration reports how many such records exist.

## Folder structure

Folders are rows in `files` with `kind = 'folder'` and an optional `parent_id`; files use the same parent relationship. The UI opens folders on double-click, builds breadcrumbs, creates/uploads into the open folder, and can move items through the context menu. Deleting a folder soft-deletes its full subtree.

## Source layout

```text
Backend/
  config/       database pool and file storage path
  middleware/   JWT authentication
  routes/       auth and owner-scoped file APIs
  scripts/      additive database migration
Frontend/src/
  components/   sign-in and registration screen
  services/     authenticated API client
```

### TiDB Cloud

TiDB Cloud Filesystem and a TiDB SQL database are separate services. The filesystem mount is a place to store uploaded file bytes; MySQL-compatible TiDB is where this API stores file records. The token shown in the Filesystem connection dialog only mounts that filesystem and is not a database credential.

After mounting TiDB Cloud Filesystem at `~/mnt-test`, set `FILE_STORAGE_PATH=~/mnt-test` in `Backend/.env` to store upload contents there. The API expands `~/` and keeps metadata in MySQL. To use a TiDB Cloud SQL instance, fill `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` from that instance's **Connect** panel, set `DB_PORT=4000`, and enable `DB_SSL=true`. If TiDB supplies a CA certificate, set `DB_SSL_CA` to its local path. For TiDB Cloud Starter/Essential, use the username shown in Connect (including its prefix) and enable TLS.

The backend can only connect after a SQL database instance and its network access are configured. The screenshots show filesystem details, not the SQL endpoint or SQL login.

## OS concept: synchronization

The API uses a promise queue as a mutex around writes in the current Node process, so two simultaneous mutations cannot interleave. MySQL uses InnoDB transactions and row locks for operations that must remain safe across separate API processes. Each mutation increments a file version so later work can add optimistic conflict detection. Reads can proceed concurrently with writes.

## Current API

- `GET /api/health` — API and database health
- `GET /api/files?parentId=<id>` — list active files in a folder (omit for root)
- `POST /api/folders` — create a folder with `{ "name": "Design" }`
- `POST /api/files/upload` — multipart upload using the `file` field
- `PATCH /api/files/:id` — rename using `{ "name": "New name" }`
- `DELETE /api/files/:id` — move to trash (soft delete)

This is a foundation for a single-user workspace: authentication, sharing permissions, folder navigation, restore-from-trash, and multi-user ownership still need to be added before production use.
