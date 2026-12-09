const { json, secret, requireAuth } = require("./_shared");

const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif"
};

exports.handler = async (event) => {
  const denied = requireAuth(event);
  if (denied) return denied;
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed." });

  const sha = (event.queryStringParameters || {}).sha || "";
  if (!/^[0-9a-f]{40}$/i.test(sha)) return json(400, { error: "Invalid image reference." });

  try {
    const owner = secret("GITHUB_OWNER");
    const repo = secret("GITHUB_REPO");
    const token = secret("GITHUB_TOKEN");
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${sha}`, {
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "private-photo-gallery"
      }
    });
    if (!response.ok) return json(response.status === 404 ? 404 : 502, { error: "Photo could not be retrieved." });
    const blob = await response.json();
    if (blob.encoding !== "base64" || typeof blob.content !== "string") return json(502, { error: "Unsupported image response." });
    const bytes = Buffer.from(blob.content.replace(/\n/g, ""), "base64");
    const ext = (event.queryStringParameters.ext || "").toLowerCase();
    // Determine the MIME from a safe extension supplied by the client is not secure.
    // GitHub blob API does not return the filename, so use image sniffing for supported formats.
    let contentType = "application/octet-stream";
    if (bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) contentType = "image/jpeg";
    else if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) contentType = "image/png";
    else if (bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP") contentType = "image/webp";
    else if (bytes.subarray(0,6).toString().startsWith("GIF8")) contentType = "image/gif";
    else if (bytes.subarray(4,12).toString().includes("ftypavif")) contentType = "image/avif";
    else return json(415, { error: "Unsupported image format." });

    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, no-store, max-age=0",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline"
      },
      body: bytes.toString("base64")
    };
  } catch (error) {
    return json(502, { error: "Unable to retrieve this photo. Check server configuration." });
  }
};
