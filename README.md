# Folio file manager

A starter file management system built with React, Express, Node.js, and MySQL. “MERN with MySQL” here means the MongoDB layer is replaced by MySQL; the rest of the JavaScript stack stays in place.

## Run locally

1. Create the schema: `mysql -u root -p < Backend/schema.sql`
2. Copy `Backend/.env.example` to `Backend/.env` and set your MySQL credentials.
3. Start the API: `cd Backend && npm install && npm run dev`
4. In another terminal, start React: `cd Frontend && npm install && npm run dev`
5. Open the Vite URL, usually `http://localhost:5173`.

The dashboard starts with demo files if the API is unavailable. With MySQL running, it lists stored files and persists new folders, uploads, renames, and trash operations. Uploads are limited to 50 MB by default and stored under `Backend/storage` (configurable with `FILE_STORAGE_PATH`).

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
