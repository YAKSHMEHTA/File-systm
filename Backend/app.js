require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
require("./config/storage");
const authRoutes = require("./routes/auth.routes");
const { router: fileRoutes } = require("./routes/files.routes");
const { pool } = require("./config/database");

const port = Number(process.env.PORT || 4000);
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
	throw new Error("Set a random JWT_SECRET of at least 32 characters in Backend/.env");
}

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_req, res) => {
	try {
		await pool.query("SELECT 1");
		res.json({ status: "ok", database: "connected" });
	} catch {
		res.status(503).json({ status: "error", message: "MySQL is unavailable" });
	}
});

app.use("/api/auth", authRoutes);
app.use("/api/files", fileRoutes);

app.use((_req, res) => {
	res.status(404).json({ error: "Route not found." });
});

app.use((error, _req, res, _next) => {
	if (error instanceof multer.MulterError) {
		const message = error.code === "LIMIT_FILE_SIZE" ? "File exceeds the upload size limit." : error.message;
		return res.status(400).json({ error: message });
	}
	if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
	console.error(error);
	res.status(500).json({ error: "The request could not be completed." });
});

const server = app.listen(port, () => console.log(`Folio API listening at http://localhost:${port}`));
async function shutdown() {
	server.close(async () => {
		await pool.end();
		process.exit(0);
	});
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
