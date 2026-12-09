const crypto = require("node:crypto");

const COOKIE_NAME = "gallery_session";
const SESSION_SECONDS = 60 * 60 * 12;

function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    },
    body: JSON.stringify(body)
  };
}

function secret(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function sign(value) {
  return crypto.createHmac("sha256", secret("SESSION_SECRET")).update(value).digest("base64url");
}

function makeSession() {
  const payload = Buffer.from(JSON.stringify({
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
    nonce: crypto.randomBytes(16).toString("hex")
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map(part => {
    const i = part.indexOf("=");
    return i < 0 ? ["", ""] : [part.slice(0, i).trim(), part.slice(i + 1).trim()];
  }).filter(([k]) => k));
}

function isAuthenticated(event) {
  try {
    const token = parseCookies(event.headers.cookie || "")[COOKIE_NAME];
    if (!token) return false;
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return false;
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number.isFinite(data.exp) && data.exp > Math.floor(Date.now() / 1000);
  } catch (_) {
    return false;
  }
}

function cookie(value, maxAge) {
  const secure = process.env.NODE_ENV === "development" ? "" : "; Secure";
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function requireAuth(event) {
  if (!isAuthenticated(event)) {
    return json(401, { error: "Please unlock your gallery first." });
  }
  return null;
}

module.exports = { json, secret, makeSession, cookie, requireAuth, isAuthenticated, SESSION_SECONDS };
