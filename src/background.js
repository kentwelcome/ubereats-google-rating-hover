const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;
const API_MIN_INTERVAL_MS = 350;
const CACHE_STORAGE_KEY = "placeRatingCache";
const CACHE_VERSION = "v2-unicode-normalize";

const ratingCache = new Map();
let cacheLoaded = false;
let nextAllowedApiTime = 0;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "GET_PLACE_RATING") {
    return false;
  }

  handleGetPlaceRating(message.payload)
    .then((result) => sendResponse(result))
    .catch(() => sendResponse({ ok: false, error: "API_ERROR" }));

  return true;
});

async function handleGetPlaceRating(payload) {
  const storeName = (payload?.storeName || "").trim();
  const areaHint = (payload?.areaHint || "").trim();
  if (!storeName) {
    return { ok: false, error: "NO_MATCH" };
  }

  const { googlePlacesApiKey } = await chrome.storage.sync.get(["googlePlacesApiKey"]);
  if (!googlePlacesApiKey) {
    return { ok: false, error: "NO_KEY" };
  }

  await loadCacheFromStorage();

  const queryText = buildQuery(storeName, areaHint);
  const cacheKey = normalize(queryText);
  const cached = ratingCache.get(cacheKey);
  if (isCacheFresh(cached)) {
    return cached.result;
  }

  await waitForRateLimitWindow();

  const result = await fetchPlaceRating(googlePlacesApiKey, storeName, areaHint);
  if (result.ok) {
    ratingCache.set(cacheKey, { timestamp: Date.now(), result });
    trimCacheIfNeeded();
    await persistCacheToStorage();
  }
  return result;
}

async function fetchPlaceRating(apiKey, storeName, areaHint) {
  const queryText = buildQuery(storeName, areaHint);

  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount"
    },
    body: JSON.stringify({
      textQuery: queryText,
      maxResultCount: 5
    })
  });

  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: "API_ERROR" };
  }

  if (response.status === 429) {
    return { ok: false, error: "RATE_LIMITED" };
  }

  if (!response.ok) {
    return { ok: false, error: "API_ERROR" };
  }

  const data = await response.json();
  const places = Array.isArray(data?.places) ? data.places : [];
  if (!places.length) {
    return { ok: false, error: "NO_MATCH" };
  }

  const best = pickBestPlace(places, storeName, areaHint);
  if (!best || typeof best.rating !== "number") {
    return { ok: false, error: "NO_MATCH" };
  }

  return {
    ok: true,
    data: {
      rating: best.rating,
      userRatingCount: best.userRatingCount || 0,
      placeId: best.id,
      mapsUrl: `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(best.id)}`
    }
  };
}

function pickBestPlace(places, storeName, areaHint) {
  const targetName = normalize(storeName);
  const areaTokens = tokenize(areaHint);

  let best = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const place of places) {
    const candidateName = normalize(place?.displayName?.text || "");
    const address = normalize(place?.formattedAddress || "");

    let score = 0;
    if (candidateName === targetName) {
      score += 100;
    } else if (candidateName.includes(targetName) || targetName.includes(candidateName)) {
      score += 50;
    }

    for (const token of areaTokens) {
      if (token && address.includes(token)) {
        score += 5;
      }
    }

    if (typeof place?.rating === "number") {
      score += 10;
    }

    if (typeof place?.userRatingCount === "number") {
      score += Math.min(place.userRatingCount / 1000, 5);
    }

    if (score > bestScore) {
      best = place;
      bestScore = score;
    }
  }

  if (!best) {
    return places[0] || null;
  }

  if (bestScore < 10) {
    return places[0] || null;
  }

  return best;
}

function buildQuery(storeName, areaHint) {
  return areaHint ? `${storeName} ${areaHint}` : storeName;
}

function tokenize(input) {
  return normalize(input)
    .split(/\s+/)
    .filter((token) => token.length > 2)
    .slice(0, 8);
}

function normalize(input) {
  return (input || "")
    .toLocaleLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isCacheFresh(entry) {
  return !!entry && Date.now() - entry.timestamp < CACHE_TTL_MS;
}

async function waitForRateLimitWindow() {
  const now = Date.now();
  const waitMs = nextAllowedApiTime > now ? nextAllowedApiTime - now : 0;
  nextAllowedApiTime = Math.max(nextAllowedApiTime, now) + API_MIN_INTERVAL_MS;
  if (waitMs > 0) {
    await delay(waitMs);
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadCacheFromStorage() {
  if (cacheLoaded) {
    return;
  }

  const stored = await chrome.storage.local.get([CACHE_STORAGE_KEY, "cacheVersion"]);
  if (stored?.cacheVersion !== CACHE_VERSION) {
    await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: {}, cacheVersion: CACHE_VERSION });
    cacheLoaded = true;
    return;
  }

  const raw = stored?.[CACHE_STORAGE_KEY];
  if (raw && typeof raw === "object") {
    const now = Date.now();
    for (const [key, value] of Object.entries(raw)) {
      if (!value || typeof value !== "object") {
        continue;
      }

      const timestamp = Number(value.timestamp);
      const result = value.result;
      if (!timestamp || now - timestamp >= CACHE_TTL_MS || !result?.ok) {
        continue;
      }

      ratingCache.set(key, { timestamp, result });
    }
  }

  trimCacheIfNeeded();
  cacheLoaded = true;
}

function trimCacheIfNeeded() {
  if (ratingCache.size <= MAX_CACHE_ENTRIES) {
    return;
  }

  const sorted = [...ratingCache.entries()].sort((a, b) => b[1].timestamp - a[1].timestamp);
  const trimmed = sorted.slice(0, MAX_CACHE_ENTRIES);
  ratingCache.clear();
  for (const [key, value] of trimmed) {
    ratingCache.set(key, value);
  }
}

async function persistCacheToStorage() {
  const obj = {};
  for (const [key, value] of ratingCache.entries()) {
    obj[key] = value;
  }

  await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: obj, cacheVersion: CACHE_VERSION });
}
