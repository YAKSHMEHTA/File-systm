# Folio File Manager

Folio is a full-stack file management application built as a practical demonstration of **Database Management System (DBMS)** and **Operating System (OS)** concepts.

Users can create accounts, organize files in nested folders, upload and download files, move or rename items, view recent files, and manage items in a trash/recycle bin.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite |
| Backend | Node.js, Express |
| Database | MySQL or TiDB Cloud |
| Storage | Local filesystem or mounted TiDB Cloud Filesystem |
| Authentication | bcrypt password hashing and JWT |

## Features

- Account registration and sign-in
- Secure, owner-protected files and folders
- Nested folder hierarchy with breadcrumbs
- Create folders and upload one or multiple files
- Rename, move, download, trash, restore, and permanently delete items
- Recent-files and trash views
- Grid and list layouts
- Search by file or folder name
- Server-side search across all owned active items
- Live storage usage, file, folder, and trash totals
- Storage-quota enforcement for uploads
- HttpOnly, SameSite JWT cookie authentication with logout
- 50 MB default upload limit per file
- Password and sign-in attempt validation
- Responsive React interface

## College Concepts Demonstrated

### DBMS concepts

- Relational database design
- Primary keys and foreign keys
- One-to-many relationships between users and files
- Parent-child relationships for folders
- `ENUM`, `UNIQUE`, `NULL`, and timestamp constraints
- InnoDB tables and transaction support
- Prepared statements and parameterized queries
- SQL indexes for owner, parent, and activity queries
- Nested queries and aggregate child-count queries
- Row locking with `SELECT ... FOR UPDATE`
- Transactions for folder moves, uploads, trash, restore, and permanent deletion
- Migration support for databases created before account ownership existed
- Login rate limiting

### OS concepts

- File storage and retrieval using a directory
- File metadata versus file-content separation
- Random UUID storage names for uploaded contents
- Upload size limits and multipart file handling
- Path validation and safe filename handling
- Concurrent write synchronization
- File move, rename, and delete operations
- Trash/recycle-bin behavior
- Recursive folder processing
- Disk and storage mount usage
- Graceful process shutdown
- Protected resources and owner-level access control

## Data Model

The database contains two main tables:

```text
users
- id
- email
- display_name
- password_hash
- role
- created_at

files
- id
- owner_id
- parent_id
- name
- kind
- extension
- mime_type
- size_bytes
- storage_key
- version
- created_at
- updated_at
- deleted_at
```

Folders and files share the `files` table. A folder's `parent_id` references another folder or is `NULL` for the root level. Only active rows have `deleted_at = NULL`.

File metadata is stored in MySQL. The file contents are stored under `Backend/storage` or in the configured mounted storage directory.

## Run Locally

Requirements:

- Node.js 22.12 or newer, or Node.js 20.19 or newer
- npm
- A running MySQL-compatible database

### 1. Create the database

For a local MySQL server:

```bash
mysql -u root -p < Backend/schema.sql
```

This creates the `folio_files` database and its tables.

For TiDB Cloud:

```bash
mysql --host=YOUR_HOST --port=4000 --user='YOUR_USER' \
  --ssl-mode=VERIFY_IDENTITY -p < Backend/schema.sql
```

Use the SQL connection values from the TiDB Cloud Connect panel. Keep TLS enabled for a public endpoint.

### 2. Configure the backend

```bash
cd Backend
npm install
cp .env.example .env
```

Set the database values in `Backend/.env`.

Create a private JWT signing key:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Add the result as `JWT_SECRET` in `Backend/.env`. Keep this file private and never commit it.

Optional environment settings include:

```env
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=folio_files
DB_SSL=false
JWT_EXPIRES_IN=12h
STORAGE_QUOTA_BYTES=10737418240
FILE_STORAGE_PATH=./storage
MAX_UPLOAD_BYTES=52428800
```

### 3. Start the backend

```bash
cd Backend
npm run migrate
npm run dev
```

The API runs at `http://localhost:4000`.

Check database connectivity at:

```text
http://localhost:4000/api/health
```

### 4. Start the frontend

Open a second terminal:

```bash
cd Frontend
npm install
npm run dev
```

Open the URL printed by Vite, usually `http://localhost:5173`, and create an account.

## Using Folio

- Sign up with a name, email, and password of at least 12 characters.
- Double-click a folder to open it.
- Use the breadcrumb trail to move upward through folders.
- Create folders or upload files while inside a folder.
- Use an item's menu to rename, move, download, trash, or manage it.
- Open `Trash` to restore or permanently delete an item.
- Open `Recent` to view recently updated items.
- Sign out from the profile area.

## Production Deployment

The deployed frontend uses a same-origin `/api` proxy so its HttpOnly session cookie works without relying on third-party cookies. `Frontend/vercel.json` sends those requests to the Render API. Leave `VITE_API_URL` unset in Vercel (or set it to `/api`); do not point the browser directly at the Render hostname.

### Vercel

- Set the project root directory to `Frontend`.
- Use `npm run build` as the build command and `dist` as the output directory.
- Ensure `VITE_API_URL` is unset or set to `/api`, then redeploy.

### Render

- Create a Web Service with root directory `Backend`, build command `npm ci`, and start command `npm start`.
- Set `NODE_ENV=production` and `FRONTEND_ORIGIN=https://file-systm.vercel.app` (add any custom frontend origins as a comma-separated list).
- Set `JWT_SECRET` to a new random value of at least 32 characters. Keep credentials in Render's environment settings, never in the repository.
- Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` for a production MySQL-compatible database. Enable `DB_SSL=true` when the provider requires TLS.
- Attach a persistent disk mounted at `/var/data`, then set `FILE_STORAGE_PATH=/var/data`. The backend refuses to start in production without an explicit storage path. Render's ordinary service filesystem is ephemeral; ensure the path is actually backed by the attached persistent disk or uploaded file contents can be lost when the service restarts or redeploys.
- Configure the Render health check path as `/api/health`. Run `npm run migrate` once against the production database before serving traffic.
- Set `MAX_UPLOAD_BYTES` and `STORAGE_QUOTA_BYTES` to values appropriate for the persistent disk capacity.

The API also permits the configured frontend origin for credentialed CORS requests. The Vercel proxy is the browser-facing API route; allow direct API access only if you deliberately configure the matching frontend origin and cookie behavior.

Moving or deleting a folder also applies to its descendants. Before a folder is moved, the API checks whether it would become a child of itself or of a descendant.

## Storage Configuration

Uploaded file contents use `Backend/storage` by default. Change the location with:

```env
FILE_STORAGE_PATH=/absolute/or/relative/storage/path
```

Relative paths are resolved from the backend directory.

For TiDB Cloud Filesystem, mount the service first and set `FILE_STORAGE_PATH` to the mount directory, for example:

```env
FILE_STORAGE_PATH=~/mnt-test
```

The mount must be available before the backend starts. The TiDB Filesystem token is used for mounting storage and is not the SQL database password.

## API Overview

File and authentication routes use the HttpOnly `folio_session` JWT cookie. The legacy `Authorization: Bearer <token>` header is still accepted by the API middleware.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an account |
| `POST` | `/api/auth/login` | Sign in |
| `GET` | `/api/auth/me` | Get the current account |
| `POST` | `/api/auth/logout` | Clear the JWT session cookie |
| `GET` | `/api/files` | List active root items |
| `GET` | `/api/files?parentId=<folder-id>` | List a folder's contents |
| `GET` | `/api/files/folders` | List folders for move navigation |
| `GET` | `/api/files/trash` | List trashed items |
| `GET` | `/api/files/search?q=<text>` | Search owned active items |
| `GET` | `/api/files/stats` | Get file, folder, trash, and storage totals |
| `GET` | `/api/files/:id/download` | Download an owned file |
| `POST` | `/api/files/folders` | Create a folder |
| `POST` | `/api/files/upload` | Upload a file using the `file` form field |
| `PATCH` | `/api/files/:id` | Rename an item |
| `PATCH` | `/api/files/:id/move` | Move an item |
| `PATCH` | `/api/files/:id/restore` | Restore an item and required ancestors |
| `DELETE` | `/api/files/:id` | Move an item and descendants to trash |
| `DELETE` | `/api/files/:id/permanent` | Permanently delete a trashed item |
| `GET` | `/api/health` | Check API and database connectivity |

Use `null` or an empty `parentId` when moving an item to the root folder.

## Synchronization and Transactions

The backend queues write operations inside each Node.js process. MySQL transactions and row locks provide additional protection when more than one process accesses the database.

Transactions are used for:

- Creating folders and uploading files
- Renaming and moving items
- Preventing folder cycles
- Moving folders and their contents to trash
- Restoring folders and their descendants
- Permanently deleting database and storage records

The process-local queue and database locks are separate mechanisms: the queue protects operations within one process, while transactions protect writes across processes.

## Security

- Passwords are stored as bcrypt hashes
- JWT sessions are stored in an HttpOnly cookie rather than browser local storage
- JWT tokens have a configurable 12-hour default lifetime
- File and folder operations require authentication
- Every database operation checks the authenticated owner's ID
- Sign-up and sign-in routes are rate limited
- CORS has a configurable frontend origin
- The server does not expose the `x-powered-by` header
- Uploads are limited in size and stored under generated names
- TLS is supported for MySQL and TiDB connections

During upgrade, the migration leaves pre-authentication file records unassigned rather than assigning them to a random account. The first registered account may claim those legacy records.

## Project Layout

```text
Backend/
  app.js                      Express app and server lifecycle
  config/
    database.js               Database pool and write synchronization
    storage.js                Upload directory configuration
  middleware/
    require-auth.js           JWT validation
  routes/
    auth.routes.js            Registration and login
    files.routes.js           File and folder operations
  scripts/
    migrate.js                Database migration
  schema.sql                  New database schema

Frontend/
  vercel.json                Same-origin API proxy for production
  src/
    App.jsx                   File browser and navigation
    components/
      AuthScreen.jsx         Authentication interface
    services/
      api.js                  Authenticated API requests
```

## Useful Commands

Run backend commands from `Backend/`:

```bash
npm run dev       # Start the API with automatic restart
npm run migrate   # Update an existing database schema
npm start         # Start the API normally
```

Run frontend commands from `Frontend/`:

```bash
npm run dev       # Start the Vite development server
npm run lint      # Run frontend lint checks
npm run build     # Create a production build
npm run preview   # Preview the production build
```

## Possible Enhancements

These features would extend the project for later demonstrations:

- File and folder sharing with owner/editor/viewer roles
- Activity and audit logs
- File-version history
- Search across name, extension, MIME type, and date
- Pagination and sorting
- Storage quotas per user
- Automatic permanent deletion of old trash items
- Password reset and email verification
- Duplicate-file detection using checksums
- Storage-usage and file-type dashboards

## Current Limits

Folio is a learning project, not a complete commercial file-management service.

- It supports individual ownership, not shared folders or collaborative permissions.
- It does not provide password reset or email verification.
- It does not maintain a historical version table for uploaded files.
- Automatic trash expiration is not implemented.
