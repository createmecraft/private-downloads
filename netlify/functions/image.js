
const { json, secret, requireAuth } = require("./_shared");
const sharp = require("sharp");

exports.handler = async (event) => {
  const denied = requireAuth(event);
  if (denied) return denied;

  if (event.httpMethod !== "GET") {
    return json(405, { error: "Method not allowed." });
  }

  const params = event.queryStringParameters || {};
  const sha = params.sha || "";

  if (!/^[0-9a-f]{40}$/i.test(sha)) {
    return json(400, { error: "Invalid image reference." });
  }

  // Supported image variants
  const variant = params.variant || "display";

  const settings = {
    thumb: { width: 480, quality: 65 },
    display: { width: 1920, quality: 82 }
  };

  if (!settings[variant]) {
    return json(400, { error: "Invalid image variant." });
  }

  const { width, quality } = settings[variant];

  try {
    const owner = secret("GITHUB_OWNER");
    const repo = secret("GITHUB_REPO");
    const token = secret("GITHUB_TOKEN");

    // Retrieve original photo from private GitHub repository
    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${sha}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "private-photo-gallery"
        }
      }
    );

    if (!response.ok) {
      return json(502, {
        error: "Could not retrieve original photo from GitHub."
      });
    }

    const blob = await response.json();

    if (blob.encoding !== "base64" || !blob.content) {
      return json(502, {
        error: "Invalid image data."
      });
    }

    const original = Buffer.from(
      blob.content.replace(/\n/g, ""),
      "base64"
    );

    // Automatically resize and compress
    const compressed = await sharp(original, {
      limitInputPixels: 100000000
    })
      .rotate()
      .resize({
        width,
        withoutEnlargement: true,
        fit: "inside"
      })
      .webp({
        quality,
        effort: 4
      })
      .toBuffer();

    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(compressed.length),
        "Cache-Control": "private, no-store, max-age=0",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline"
      },
      body: compressed.toString("base64")
    };

  } catch (error) {
    return json(502, {
      error: "Image processing failed. Check the image format and server logs."
    });
  }
};
