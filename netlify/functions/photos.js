const { json, secret, requireAuth } = require("./_shared");
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);

function ext(path) {
  const match = path.toLowerCase().match(/\.[^.\/]+$/);
  return match ? match[0] : "";
}

async function github(path) {
  const owner = secret("GITHUB_OWNER");
  const repo = secret("GITHUB_REPO");
  const branch = process.env.GITHUB_BRANCH || "main";
  const token = secret("GITHUB_TOKEN");
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`;
  const response = await fetch(url, {
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "private-photo-gallery"
    }
  });
  if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
  return response.json();
}

async function walk(path, results, depth = 0) {
  if (depth > 8) throw new Error("Photo folder nesting is too deep.");
  const entries = await github(path);
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    if (entry.type === "dir") await walk(entry.path, results, depth + 1);
    else if (entry.type === "file" && IMAGE_EXTENSIONS.has(ext(entry.name))) {
      results.push({ name: entry.name, path: entry.path, sha: entry.sha, size: entry.size });
    }
    if (results.length > 1000) throw new Error("This starter supports up to 1,000 photos per listing.");
  }
}

exports.handler = async (event) => {
  const denied = requireAuth(event);
  if (denied) return denied;
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed." });
  try {
    const root = (process.env.GITHUB_PHOTO_DIR || "photos").replace(/^\/+|\/+$/g, "");
    const results = [];
    await walk(root, results);
    results.sort((a,b) => a.path.localeCompare(b.path));
    return json(200, { photos: results });
  } catch (error) {
    return json(502, { error: "Could not read the private photo repository. Check the repository settings and token permissions." });
  }
};
