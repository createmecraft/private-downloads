const crypto = require("node:crypto");
const { json, secret, makeSession, cookie, requireAuth, isAuthenticated, SESSION_SECONDS } = require("./_shared");

// Basic per-instance throttling. Use a managed edge/WAF rate limit for distributed protection.
const attempts = new Map();

exports.handler = async (event) => {
  try {
    if (event.httpMethod === "GET") {
      return isAuthenticated(event) ? json(200, { authenticated: true }) : json(401, { authenticated: false });
    }
    if (event.httpMethod === "DELETE") {
      return json(200, { ok: true }, { "Set-Cookie": cookie("", 0) });
    }
    if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed." });

    const ip = event.headers["x-nf-client-connection-ip"] || (event.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    const now = Date.now();
    const record = attempts.get(ip) || { count: 0, reset: now + 10 * 60 * 1000 };
    if (now > record.reset) { record.count = 0; record.reset = now + 10 * 60 * 1000; }
    if (record.count >= 8) return json(429, { error: "Too many attempts. Try again in a few minutes." });

    let body;
    try { body = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { error: "Invalid request." }); }
    const supplied = typeof body.password === "string" ? body.password : "";
    const expected = secret("GALLERY_PASSWORD");
    const a = crypto.createHash("sha256").update(supplied).digest();
    const b = crypto.createHash("sha256").update(expected).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      record.count += 1;
      attempts.set(ip, record);
      return json(401, { error: "Incorrect password. Please try again." });
    }
    attempts.delete(ip);
    return json(200, { authenticated: true }, { "Set-Cookie": cookie(makeSession(), SESSION_SECONDS) });
  } catch (_) {
    return json(500, { error: "Server configuration error. Check your Netlify environment variables." });
  }
};
