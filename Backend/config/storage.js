const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const configuredPath = process.env.FILE_STORAGE_PATH || path.join(__dirname, "..", "storage");
const expandedPath = configuredPath.startsWith("~/") ? path.join(os.homedir(), configuredPath.slice(2)) : configuredPath;
const storageRoot = path.resolve(expandedPath);
fs.mkdirSync(storageRoot, { recursive: true });

module.exports = { storageRoot };
