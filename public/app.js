const API = "/.netlify/functions";
const $ = (id) => document.getElementById(id);
let photos = [];
let visiblePhotos = [];
let currentIndex = 0;
let objectUrls = new Map();

async function api(path, options = {}) {
  const response = await fetch(`${API}/${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: { ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function showLogin() {
  $("gallery-screen").hidden = true;
  $("viewer").hidden = true;
  $("login-screen").hidden = false;
  $("password").value = "";
  $("password").focus();
}

async function showGallery() {
  $("login-screen").hidden = true;
  $("gallery-screen").hidden = false;
  await loadPhotos();
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("login-button");
  const error = $("login-error");
  button.disabled = true;
  button.textContent = "Unlocking…";
  error.textContent = "";
  try {
    await api("auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    await showGallery();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Unlock gallery <span>↗</span>';
  }
});

$("logout-button").addEventListener("click", async () => {
  try { await api("auth", { method: "DELETE" }); } catch (_) {}
  clearObjectUrls();
  photos = [];
  showLogin();
});

function clearObjectUrls() {
  for (const url of objectUrls.values()) URL.revokeObjectURL(url);
  objectUrls.clear();
}

async function getPhotoUrl(photo) {
  if (objectUrls.has(photo.sha)) return objectUrls.get(photo.sha);
  const response = await fetch(`${API}/image?sha=${encodeURIComponent(photo.sha)}`, {
    credentials: "same-origin",
    cache: "no-store"
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Could not load photo.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  objectUrls.set(photo.sha, url);
  return url;
}

async function loadPhotos() {
  const grid = $("photo-grid");
  grid.innerHTML = '<p class="muted">Loading your photos…</p>';
  $("empty-state").hidden = true;
  try {
    const data = await api("photos");
    photos = data.photos || [];
    $("photo-count").textContent = `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;
    renderPhotos();
  } catch (err) {
    grid.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));
}

function renderPhotos() {
  const query = $("search").value.trim().toLowerCase();
  const sort = $("sort").value;
  visiblePhotos = photos.filter(p => p.name.toLowerCase().includes(query) || p.path.toLowerCase().includes(query));
  visiblePhotos.sort((a,b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    return sort === "oldest" ? a.path.localeCompare(b.path) : b.path.localeCompare(a.path);
  });
  const grid = $("photo-grid");
  grid.innerHTML = "";
  $("empty-state").hidden = visiblePhotos.length !== 0;
  visiblePhotos.forEach((photo, index) => {
    const button = document.createElement("button");
    button.className = "photo-card";
    button.type = "button";
    button.setAttribute("aria-label", `Open ${photo.name}`);
    const img = document.createElement("img");
    img.alt = photo.name;
    img.loading = index < 12 ? "eager" : "lazy";
    img.decoding = "async";
    img.src = `${API}/image?sha=${encodeURIComponent(photo.sha)}`;
    // The image endpoint itself checks the HttpOnly session on every request.
    const label = document.createElement("span");
    label.className = "photo-name";
    label.textContent = photo.name;
    button.append(img, label);
    button.addEventListener("click", () => openViewer(index));
    grid.append(button);
  });
}

async function openViewer(index) {
  currentIndex = index;
  $("viewer").hidden = false;
  document.body.style.overflow = "hidden";
  await updateViewer();
}

async function updateViewer() {
  const photo = visiblePhotos[currentIndex];
  if (!photo) return;
  $("viewer-image").alt = photo.name;
  $("viewer-image").src = `${API}/image?sha=${encodeURIComponent(photo.sha)}`;
  $("viewer-caption").textContent = photo.path;
}

function closeViewer() {
  $("viewer").hidden = true;
  document.body.style.overflow = "";
  $("viewer-image").removeAttribute("src");
}

$("close-viewer").addEventListener("click", closeViewer);
$("previous-photo").addEventListener("click", () => {
  if (!visiblePhotos.length) return;
  currentIndex = (currentIndex - 1 + visiblePhotos.length) % visiblePhotos.length;
  updateViewer();
});
$("next-photo").addEventListener("click", () => {
  if (!visiblePhotos.length) return;
  currentIndex = (currentIndex + 1) % visiblePhotos.length;
  updateViewer();
});
$("search").addEventListener("input", renderPhotos);
$("sort").addEventListener("change", renderPhotos);
document.addEventListener("keydown", (event) => {
  if ($("viewer").hidden) return;
  if (event.key === "Escape") closeViewer();
  if (event.key === "ArrowLeft") $("previous-photo").click();
  if (event.key === "ArrowRight") $("next-photo").click();
});
let touchStartX = null;
$("viewer").addEventListener("touchstart", e => { touchStartX = e.changedTouches[0].screenX; }, {passive:true});
$("viewer").addEventListener("touchend", e => {
  if (touchStartX === null) return;
  const dx = e.changedTouches[0].screenX - touchStartX;
  if (Math.abs(dx) > 55) (dx > 0 ? $("previous-photo") : $("next-photo")).click();
  touchStartX = null;
}, {passive:true});

(async function init() {
  try {
    await api("auth");
    await showGallery();
  } catch (_) {
    showLogin();
  }
})();
