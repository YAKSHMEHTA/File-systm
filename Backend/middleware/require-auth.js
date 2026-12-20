const jwt = require("jsonwebtoken");

function requireAuth(req, res, next) {
	const authorization = req.get("authorization") || "";
	const [scheme, token] = authorization.split(" ");
	const cookieHeader = req.headers.cookie || "";
	const cookieToken = cookieHeader
		.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith("folio_session="))
		?.slice("folio_session=".length);
	const bearerToken = scheme === "Bearer" ? token : null;
	const sessionToken = cookieToken || bearerToken;
	if (!sessionToken) return res.status(401).json({ error: "Sign in to continue." });

	try {
		const claims = jwt.verify(sessionToken, process.env.JWT_SECRET, { algorithms: ["HS256"] });
		req.user = { id: claims.sub, email: claims.email, role: claims.role };
		next();
	} catch {
		res.status(401).json({ error: "Your session has expired. Sign in again." });
	}
}

module.exports = { requireAuth };
