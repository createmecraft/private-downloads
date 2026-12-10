
const API = "/.netlify/functions";
const $ = (id) => document.getElementById(id);

let photos = [];
let visiblePhotos = [];
let currentIndex = 0;

const objectUrls = new Map();
const pendingRequests = new Map();

const MAX_CACHED_IMAGES = 50;
const MAX_CONCURRENT_DOWNLOADS = 4;

let activeDownloads = 0;
let downloadQueue = [];
let imageObserver = null;
let viewerRequestId = 0;
let sessionGeneration = 0;
let touchStartX = null;

// ==========================================
// API
// ==========================================

async function api(path, options = {}) {
  const response = await fetch(`${API}/${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: { ...(options.headers || {}) }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong.");
  }

  return data;
}

// ==========================================
// AUTHENTICATION
// ==========================================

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
      body: JSON.stringify({
        password: $("password").value
      })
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
  try {
    await api("auth", { method: "DELETE" });
  } catch (_) {}

  clearObjectUrls();

  photos = [];
  visiblePhotos = [];

  showLogin();
});

// ==========================================
// IMAGE CACHE
// ==========================================

function clearObjectUrls() {
  sessionGeneration++;

  for (const url of objectUrls.values()) {
    URL.revokeObjectURL(url);
  }

  objectUrls.clear();
  pendingRequests.clear();
  downloadQueue = [];

  if (imageObserver) {
    imageObserver.disconnect();
    imageObserver = null;
  }
}

function touchCache(key) {
  const url = objectUrls.get(key);

  if (!url) return null;

  // Move recently used images to the end.
  objectUrls.delete(key);
  objectUrls.set(key, url);

  return url;
}

function cacheImage(key, url) {
  if (objectUrls.has(key)) {
    URL.revokeObjectURL(url);
    touchCache(key);
    return;
  }

  objectUrls.set(key, url);

  // Remove oldest cached images when memory limit is reached.
  while (objectUrls.size > MAX_CACHED_IMAGES) {
    const oldestKey = objectUrls.keys().next().value;
    const oldestUrl = objectUrls.get(oldestKey);

    URL.revokeObjectURL(oldestUrl);
    objectUrls.delete(oldestKey);
  }
}

// ==========================================
// DOWNLOAD QUEUE
// ==========================================

function processDownloadQueue() {
  while (
    activeDownloads < MAX_CONCURRENT_DOWNLOADS &&
    downloadQueue.length > 0
  ) {
    const task = downloadQueue.shift();

    activeDownloads++;

    Promise.resolve()
      .then(task)
      .finally(() => {
        activeDownloads--;
        processDownloadQueue();
      });
  }
}

// ==========================================
// COMPRESSED IMAGE DELIVERY
// ==========================================

async function getPhotoUrl(photo, variant = "display") {
  if (!["thumb", "display"].includes(variant)) {
    throw new Error("Invalid image variant.");
  }

  const cacheKey = `${photo.sha}:${variant}`;

  const cached = touchCache(cacheKey);

  if (cached) return cached;

  if (pendingRequests.has(cacheKey)) {
    return pendingRequests.get(cacheKey);
  }

  const generation = sessionGeneration;

  const promise = new Promise((resolve, reject) => {
    downloadQueue.push(async () => {
      try {
        const response = await fetch(
          `${API}/image?sha=${encodeURIComponent(photo.sha)}&variant=${variant}`,
          {
            credentials: "same-origin",
            cache: "no-store"
          }
        );

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));

          throw new Error(
            data.error || "Could not load photo."
          );
        }

        const blob = await response.blob();

        if (generation !== sessionGeneration) {
          reject(new Error("Gallery session ended."));
          return;
        }

        const url = URL.createObjectURL(blob);

        cacheImage(cacheKey, url);

        resolve(url);

      } catch (error) {
        reject(error);
      }
    });
  });

  pendingRequests.set(cacheKey, promise);

  promise.finally(() => {
    if (pendingRequests.get(cacheKey) === promise) {
      pendingRequests.delete(cacheKey);
    }
  }).catch(() => {});

  processDownloadQueue();

  return promise;
}

// ==========================================
// LOAD PHOTOS
// ==========================================

async function loadPhotos() {
  const grid = $("photo-grid");

  grid.innerHTML =
    '<p class="muted">Loading your photos…</p>';

  $("empty-state").hidden = true;

  try {
    const data = await api("photos");

    photos = data.photos || [];

    $("photo-count").textContent =
      `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;

    renderPhotos();

  } catch (err) {
    grid.innerHTML =
      `<p class="error">${escapeHtml(err.message)}</p>`;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

// ==========================================
// LAZY LOADING
// ==========================================

function setupImageObserver() {
  if (imageObserver) {
    imageObserver.disconnect();
  }

  imageObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;

      const img = entry.target;

      imageObserver.unobserve(img);

      loadGridImage(img);
    });

  }, {
    rootMargin: "500px 0px",
    threshold: 0.01
  });
}

async function loadGridImage(img) {
  const sha = img.dataset.sha;

  if (!sha || img.dataset.loading === "true") return;

  img.dataset.loading = "true";

  try {
    const photo = photos.find(p => p.sha === sha);

    if (!photo) return;

    // Grid uses lightweight WebP thumbnails.
    const url = await getPhotoUrl(photo, "thumb");

    if (!img.isConnected) return;

    img.src = url;

    if (img.decode) {
      await img.decode().catch(() => {});
    }

    if (!img.isConnected) return;

    img.style.opacity = "1";
    img.dataset.loaded = "true";

  } catch (_) {
    if (img.isConnected) {
      img.style.opacity = "0.35";
      img.alt = "Image could not be loaded";
    }
  }
}

// ==========================================
// RENDER GALLERY
// ==========================================

function renderPhotos() {
  const query = $("search").value.trim().toLowerCase();
  const sort = $("sort").value;

  visiblePhotos = photos.filter(p =>
    p.name.toLowerCase().includes(query) ||
    p.path.toLowerCase().includes(query)
  );

  visiblePhotos.sort((a, b) => {
    if (sort === "name") {
      return a.name.localeCompare(b.name);
    }

    return sort === "oldest"
      ? a.path.localeCompare(b.path)
      : b.path.localeCompare(a.path);
  });

  const grid = $("photo-grid");

  grid.innerHTML = "";

  if (imageObserver) {
    imageObserver.disconnect();
  }

  setupImageObserver();

  $("empty-state").hidden =
    visiblePhotos.length !== 0;

  visiblePhotos.forEach((photo, index) => {
    const button = document.createElement("button");

    button.className = "photo-card";
    button.type = "button";

    button.setAttribute(
      "aria-label",
      `Open ${photo.name}`
    );

    const img = document.createElement("img");

    img.alt = photo.name;
    img.loading = index < 8 ? "eager" : "lazy";
    img.decoding = "async";

    img.dataset.sha = photo.sha;

    img.style.opacity = "0";
    img.style.transition = "opacity 250ms ease";

    const label = document.createElement("span");

    label.className = "photo-name";
    label.textContent = photo.name;

    button.append(img, label);

    button.addEventListener("click", () => {
      openViewer(index);
    });

    grid.append(button);

    if (index < 8) {
      loadGridImage(img);
    } else {
      imageObserver.observe(img);
    }
  });
}

// ==========================================
// PRELOAD NEXT PHOTO
// ==========================================

function preloadNeighbors() {
  if (!visiblePhotos.length) return;

  const next = visiblePhotos[
    (currentIndex + 1) % visiblePhotos.length
  ];

  if (next) {
    getPhotoUrl(next, "display").catch(() => {});
  }
}

// ==========================================
// FULLSCREEN PHOTO VIEWER
// ==========================================

async function openViewer(index) {
  currentIndex = index;

  $("viewer").hidden = false;

  document.body.style.overflow = "hidden";

  await updateViewer();
}

async function updateViewer() {
  const photo = visiblePhotos[currentIndex];

  if (!photo) return;

  const requestId = ++viewerRequestId;

  const img = $("viewer-image");

  img.alt = photo.name;
  img.style.opacity = "0";

  $("viewer-caption").textContent = photo.path;

  try {
    // Fullscreen uses larger WebP images.
    const url = await getPhotoUrl(photo, "display");

    if (
      requestId !== viewerRequestId ||
      $("viewer").hidden
    ) {
      return;
    }

    img.src = url;

    if (img.decode) {
      await img.decode().catch(() => {});
    }

    if (requestId !== viewerRequestId) return;

    img.style.opacity = "1";

    preloadNeighbors();

  } catch (_) {
    if (requestId === viewerRequestId) {
      $("viewer-caption").textContent =
        "Unable to load this photo.";
    }
  }
}

function closeViewer() {
  viewerRequestId++;

  $("viewer").hidden = true;

  document.body.style.overflow = "";

  $("viewer-image").removeAttribute("src");
  $("viewer-image").style.opacity = "0";
}

// ==========================================
// PHOTO NAVIGATION
// ==========================================

$("close-viewer").addEventListener("click", closeViewer);

$("previous-photo").addEventListener("click", () => {
  if (!visiblePhotos.length) return;

  currentIndex =
    (currentIndex - 1 + visiblePhotos.length) %
    visiblePhotos.length;

  updateViewer();
});

$("next-photo").addEventListener("click", () => {
  if (!visiblePhotos.length) return;

  currentIndex =
    (currentIndex + 1) % visiblePhotos.length;

  updateViewer();
});

// ==========================================
// SEARCH AND SORT
// ==========================================

$("search").addEventListener("input", renderPhotos);

$("sort").addEventListener("change", renderPhotos);

// ==========================================
// KEYBOARD NAVIGATION
// ==========================================

document.addEventListener("keydown", (event) => {
  if ($("viewer").hidden) return;

  if (event.key === "Escape") {
    closeViewer();
  }

  if (event.key === "ArrowLeft") {
    $("previous-photo").click();
  }

  if (event.key === "ArrowRight") {
    $("next-photo").click();
  }
});

// ==========================================
// MOBILE SWIPE NAVIGATION
// ==========================================

$("viewer").addEventListener("touchstart", event => {
  touchStartX = event.changedTouches[0].screenX;
}, { passive: true });

$("viewer").addEventListener("touchend", event => {
  if (touchStartX === null) return;

  const dx =
    event.changedTouches[0].screenX - touchStartX;

  if (Math.abs(dx) > 55) {
    (
      dx > 0
        ? $("previous-photo")
        : $("next-photo")
    ).click();
  }

  touchStartX = null;

}, { passive: true });

// ==========================================
// INITIALIZATION
// ==========================================

(async function init() {
  try {
    await api("auth");
    await showGallery();

  } catch (_) {
    showLogin();
  }
})();
