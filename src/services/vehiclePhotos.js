/**
 * src/services/vehiclePhotos.js
 *
 * Finds a REAL photo of a vehicle on Wikimedia Commons (free, no key, CORS-enabled)
 * when a listing has no photo of its own. Returns the image plus its author and
 * licence so the UI can credit it properly.
 *
 * Results are cached in localStorage, so each model is looked up once per browser.
 */
const API = "https://commons.wikimedia.org/w/api.php";
const CACHE_KEY = "knPhotoCache-v1";

// Titles we never want (interiors, parts, logos, wrecks, toys...)
const UNWANTED =
  /interior|engine|dashboard|cockpit|logo|badge|emblem|seat|steering|wheel|headlight|taillight|tail light|dealership|showroom|accident|crash|damage|burn|wreck|scrap|toy|model car|lego|diecast|drawing|sketch|poster|brochure|advert|sticker|speedometer|gearbox|exhaust/i;

const memory = new Map(); // key -> Promise<result | null>

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeCache(key, value) {
  try {
    const all = readCache();
    all[key] = value;
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: caching is optional */
  }
}

const stripHtml = (html = "") => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

async function search(query, mustContain) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*", // anonymous CORS
    generator: "search",
    gsrnamespace: "6", // File: pages
    gsrlimit: "20",
    gsrsearch: `${query} filetype:bitmap`,
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    iiurlwidth: "960",
    iiextmetadatafilter: "Artist|LicenseShortName",
  });
  const res = await fetch(`${API}?${params}`);
  if (!res.ok) throw new Error("Photo search failed");
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => a.index - b.index);

  for (const p of pages) {
    const info = p.imageinfo?.[0];
    const title = p.title.toLowerCase();
    if (!info || UNWANTED.test(title)) continue;
    if (mustContain && !title.includes(mustContain)) continue;
    if (info.width < 900 || info.width < info.height) continue; // want a landscape, decent-size photo
    return {
      url: info.thumburl || info.url,
      page: info.descriptionurl,
      author: stripHtml(info.extmetadata?.Artist?.value) || "Wikimedia Commons contributor",
      license: stripHtml(info.extmetadata?.LicenseShortName?.value) || "",
    };
  }
  return null;
}

/** vehicle: { name, brand, model } -> { url, page, author, license } | null */
export function findVehiclePhoto(vehicle) {
  const name = (vehicle.name || `${vehicle.brand} ${vehicle.model}`).trim();
  const key = name.toLowerCase();
  if (memory.has(key)) return memory.get(key);

  const cached = readCache()[key];
  if (cached) {
    const p = Promise.resolve(cached);
    memory.set(key, p);
    return p;
  }

  // Try the exact name first, then drop trims like "6G" / "EV" / "Crysta".
  const brand = vehicle.brand || name.split(" ")[0];
  const modelWord = (vehicle.model || name).split(" ")[0];
  const attempts = [
    [name, modelWord.toLowerCase()],
    [`${brand} ${modelWord}`, modelWord.toLowerCase()],
  ];

  const p = (async () => {
    for (const [q, must] of attempts) {
      try {
        const hit = await search(q, must);
        if (hit) {
          writeCache(key, hit);
          return hit;
        }
      } catch {
        return null; // offline or blocked: don't cache a failure
      }
    }
    return null;
  })();
  memory.set(key, p);
  return p;
}
