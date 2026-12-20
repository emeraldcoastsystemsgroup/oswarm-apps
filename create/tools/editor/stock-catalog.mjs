
export const STOCK_LICENSE = Object.freeze({
  source: 'create-stock',
  author: 'Open Swarm Stock Collection',
  license: 'CC0 1.0 Universal (Public Domain)',
  licenseCode: 'CC0-1.0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
});

export const STOCK_CATEGORIES = Object.freeze([
  'landscapes', 'backgrounds', 'business', 'abstract', 'textures', 'icons',
]);

/** Curated CC0 1.0 Public Domain visual stock catalog (18 original compositions across 6 categories). */
export const STOCK_CATALOG = Object.freeze([
  Object.freeze({ id: 'sunrise-coastline', title: 'Sunrise Coastline', category: 'landscapes', width: 1200, height: 800, tags: ['sunrise', 'coast', 'ocean', 'beach', 'sea', 'horizon', 'sky', 'nature', 'photo'] }),
  Object.freeze({ id: 'emerald-mountain-ridge', title: 'Emerald Mountain Ridge', category: 'landscapes', width: 1200, height: 800, tags: ['mountain', 'emerald', 'ridge', 'forest', 'peaks', 'nature', 'landscape'] }),
  Object.freeze({ id: 'golden-hour-horizon', title: 'Golden Hour Horizon', category: 'landscapes', width: 1200, height: 800, tags: ['sunset', 'golden', 'warm', 'desert', 'dunes', 'horizon', 'landscape'] }),
  Object.freeze({ id: 'ocean-wave-crest', title: 'Ocean Wave Crest', category: 'landscapes', width: 1200, height: 800, tags: ['ocean', 'wave', 'water', 'blue', 'coastal', 'marine', 'sea'] }),
  Object.freeze({ id: 'product-podium-backdrop', title: 'Product Podium Backdrop', category: 'backgrounds', width: 1080, height: 1080, tags: ['podium', 'studio', 'product', 'stage', 'minimal', 'ecommerce', 'backdrop'] }),
  Object.freeze({ id: 'midnight-starfield', title: 'Midnight Starfield', category: 'backgrounds', width: 1200, height: 800, tags: ['night', 'stars', 'space', 'galaxy', 'dark', 'sky', 'backdrop'] }),
  Object.freeze({ id: 'watercolor-wash', title: 'Watercolor Wash', category: 'backgrounds', width: 1200, height: 800, tags: ['watercolor', 'pastel', 'soft', 'paint', 'art', 'backdrop', 'invitation'] }),
  Object.freeze({ id: 'studio-desk-flatlay', title: 'Studio Desk Flatlay', category: 'business', width: 1200, height: 800, tags: ['desk', 'workspace', 'laptop', 'notebook', 'office', 'business', 'flatlay'] }),
  Object.freeze({ id: 'clean-office-architecture', title: 'Clean Office Architecture', category: 'business', width: 1200, height: 800, tags: ['architecture', 'building', 'glass', 'corporate', 'office', 'modern', 'city'] }),
  Object.freeze({ id: 'minimalist-coffee-pour', title: 'Minimalist Coffee Pour', category: 'business', width: 1080, height: 1080, tags: ['coffee', 'cafe', 'cup', 'morning', 'latte', 'hospitality', 'minimal'] }),
  Object.freeze({ id: 'warm-terracotta-abstract', title: 'Warm Terracotta Abstract', category: 'abstract', width: 1080, height: 1080, tags: ['terracotta', 'arch', 'organic', 'boho', 'warm', 'abstract', 'modern'] }),
  Object.freeze({ id: 'geometric-bauhaus-shapes', title: 'Geometric Bauhaus Shapes', category: 'abstract', width: 1080, height: 1080, tags: ['bauhaus', 'geometric', 'shapes', 'poster', 'bold', 'abstract', 'retro'] }),
  Object.freeze({ id: 'botanical-leaf-study', title: 'Botanical Leaf Study', category: 'abstract', width: 1080, height: 1080, tags: ['botanical', 'leaf', 'plant', 'green', 'foliage', 'organic', 'nature'] }),
  Object.freeze({ id: 'soft-paper-grain', title: 'Soft Paper Grain', category: 'textures', width: 1200, height: 800, tags: ['paper', 'cream', 'linen', 'grain', 'stationery', 'texture', 'subtle'] }),
  Object.freeze({ id: 'editorial-grid-pattern', title: 'Editorial Grid Pattern', category: 'textures', width: 1200, height: 800, tags: ['grid', 'editorial', 'swiss', 'graph', 'notebook', 'texture', 'layout'] }),
  Object.freeze({ id: 'blueprint-tech-grid', title: 'Blueprint Tech Grid', category: 'textures', width: 1200, height: 800, tags: ['blueprint', 'engineering', 'cad', 'tech', 'cyan', 'grid', 'texture'] }),
  Object.freeze({ id: 'modern-crest-emblem', title: 'Modern Crest Emblem', category: 'icons', width: 800, height: 800, tags: ['crest', 'badge', 'shield', 'emblem', 'logo', 'icon', 'brand'] }),
  Object.freeze({ id: 'cozy-bakery-badge', title: 'Cozy Bakery Emblem', category: 'icons', width: 800, height: 800, tags: ['bakery', 'wheat', 'craft', 'stamp', 'badge', 'food', 'icon'] }),
]);

const BY_ID = new Map(STOCK_CATALOG.map((item) => [item.id, item]));

/** @description Build canonical attribution metadata persisted on owned project images.
 * @param {object} item Stock catalog entry.
 * @returns {object} Normalized attribution object. */
export function stockAttribution(item) {
  return {
    source: STOCK_LICENSE.source,
    catalogId: item.id,
    title: item.title,
    author: STOCK_LICENSE.author,
    license: STOCK_LICENSE.license,
    licenseCode: STOCK_LICENSE.licenseCode,
    licenseUrl: STOCK_LICENSE.licenseUrl,
  };
}

/** @description Format a short single-line attribution summary for layer inspectors.
 * @param {object|null|undefined} attribution Persisted image attribution metadata.
 * @returns {string} Human-readable credit and license string. */
export function formatAttributionSummary(attribution) {
  if (!attribution) return '';
  const parts = [attribution.title, attribution.author, attribution.license].filter(Boolean);
  return parts.join(' · ');
}

/** @description Look up one stock catalog item by exact identifier.
 * @param {string} id Stock item identifier.
 * @returns {object|null} Matching catalog entry or null. */
export function getStockItem(id) {
  return typeof id === 'string' ? (BY_ID.get(id.trim()) ?? null) : null;
}

/** @description Search the curated CC0 stock library by keywords and optional category.
 * @param {{ query?: string, category?: string, limit?: number }} [options] Search filters.
 * @returns {object[]} Matching catalog items with attribution and preview path. */
export function searchStockCatalog(options = {}) {
  const category = typeof options.category === 'string' ? options.category.trim().toLowerCase() : '';
  const rawQuery = typeof options.query === 'string' ? options.query.trim().toLowerCase() : '';
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
  const limit = Math.max(1, Math.min(50, Math.trunc(Number(options.limit) || 24)));
  const matches = STOCK_CATALOG.filter((item) => {
    if (category && item.category !== category) return false;
    if (!tokens.length) return true;
    const hay = `${item.id} ${item.title} ${item.category} ${item.tags.join(' ')} ${STOCK_LICENSE.author} ${STOCK_LICENSE.licenseCode} ${STOCK_LICENSE.license}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
  return matches.slice(0, limit).map((item) => ({
    ...item,
    previewUrl: `/api/create/stock/${encodeURIComponent(item.id)}/preview`,
    attribution: stockAttribution(item),
  }));
}

function wrapSvg(w, h, body) {
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
}

function landscapeBody(id) {
  if (id === 'sunrise-coastline') {
    return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="52%" stop-color="#f97316"/><stop offset="100%" stop-color="#fde68a"/></linearGradient><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#0c4a6e"/></linearGradient></defs>`
      + `<rect width="1200" height="490" fill="url(#sky)"/><circle cx="620" cy="430" r="120" fill="#fef08a" opacity="0.92"/><circle cx="620" cy="430" r="175" fill="#fdba74" opacity="0.32"/>`
      + `<rect y="485" width="1200" height="315" fill="url(#sea)"/><ellipse cx="620" cy="520" rx="220" ry="18" fill="#fde68a" opacity="0.55"/>`
      + `<path d="M0 640 Q320 590 620 635 T1200 625 L1200 800 L0 800 Z" fill="#e2c799"/><path d="M0 640 Q320 595 620 638 T1200 628" fill="none" stroke="#ffffff" stroke-width="10" opacity="0.72"/>`;
  }
  if (id === 'emerald-mountain-ridge') {
    return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0f766e"/><stop offset="65%" stop-color="#5eead4"/><stop offset="100%" stop-color="#ecfeff"/></linearGradient></defs>`
      + `<rect width="1200" height="800" fill="url(#sky)"/><circle cx="930" cy="190" r="78" fill="#fef9c3" opacity="0.9"/>`
      + `<polygon points="0,560 220,280 460,520 710,230 980,500 1200,320 1200,800 0,800" fill="#115e59"/>`
      + `<polygon points="0,620 310,360 580,580 860,340 1200,590 1200,800 0,800" fill="#065f46"/>`
      + `<polygon points="0,680 260,520 540,660 880,490 1200,660 1200,800 0,800" fill="#064e3b"/>`;
  }
  if (id === 'golden-hour-horizon') {
    return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7c2d12"/><stop offset="55%" stop-color="#ea580c"/><stop offset="100%" stop-color="#fef08a"/></linearGradient></defs>`
      + `<rect width="1200" height="800" fill="url(#sky)"/><circle cx="420" cy="430" r="135" fill="#fef9c3" opacity="0.88"/>`
      + `<path d="M0 530 Q300 450 620 520 T1200 490 L1200 800 L0 800 Z" fill="#c2410c"/>`
      + `<path d="M0 620 Q360 540 720 620 T1200 590 L1200 800 L0 800 Z" fill="#9a3412"/>`
      + `<path d="M0 710 Q420 660 820 720 T1200 690 L1200 800 L0 800 Z" fill="#431407"/>`;
  }
  return `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient></defs>`
    + `<rect width="1200" height="800" fill="url(#bg)"/>`
    + `<path d="M0 440 C260 280 480 280 720 430 C920 555 1060 510 1200 410 L1200 800 L0 800 Z" fill="#0369a1"/>`
    + `<path d="M0 530 C280 390 540 420 800 550 C980 640 1100 610 1200 540 L1200 800 L0 800 Z" fill="#075985"/>`
    + `<path d="M0 445 C260 285 480 285 720 435 C920 560 1060 515 1200 415" fill="none" stroke="#e0f2fe" stroke-width="18" stroke-linecap="round"/>`;
}

function backgroundBody(id) {
  if (id === 'product-podium-backdrop') {
    return `<defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient><radialGradient id="spot" cx="50%" cy="35%" r="55%"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="100%" stop-color="#cbd5e1" stop-opacity="0"/></radialGradient></defs>`
      + `<rect width="1080" height="1080" fill="url(#wall)"/><rect width="1080" height="1080" fill="url(#spot)"/>`
      + `<rect x="190" y="130" width="700" height="620" rx="350" fill="#dbeafe" opacity="0.55"/>`
      + `<rect y="740" width="1080" height="340" fill="#cbd5e1"/><ellipse cx="540" cy="770" rx="280" ry="44" fill="#94a3b8" opacity="0.35"/>`
      + `<rect x="290" y="650" width="500" height="130" fill="#f1f5f9"/><ellipse cx="540" cy="650" rx="250" ry="38" fill="#ffffff"/><ellipse cx="540" cy="780" rx="250" ry="38" fill="#e2e8f0"/>`;
  }
  if (id === 'midnight-starfield') {
    const stars = [[120,140,3],[240,80,2],[390,210,4],[540,120,2],[720,90,3],[880,180,4],[1060,110,3],[180,340,2],[470,320,3],[660,260,2],[960,310,3],[1110,280,2],[310,470,2],[820,420,3],[1020,490,2]]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f8fafc" opacity="0.9"/>`).join('');
    return `<defs><linearGradient id="ns" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#020617"/><stop offset="55%" stop-color="#1e1b4b"/><stop offset="100%" stop-color="#312e81"/></linearGradient></defs>`
      + `<rect width="1200" height="800" fill="url(#ns)"/><ellipse cx="640" cy="360" rx="460" ry="180" fill="#6366f1" opacity="0.18" transform="rotate(-18 640 360)"/>`
      + `<circle cx="920" cy="210" r="64" fill="#e2e8f0"/><circle cx="944" cy="196" r="58" fill="#1e1b4b"/>${stars}`;
  }
  return `<defs><radialGradient id="w1" cx="25%" cy="30%" r="55%"><stop offset="0%" stop-color="#f9a8d4" stop-opacity="0.72"/><stop offset="100%" stop-color="#f9a8d4" stop-opacity="0"/></radialGradient><radialGradient id="w2" cx="76%" cy="38%" r="52%"><stop offset="0%" stop-color="#93c5fd" stop-opacity="0.7"/><stop offset="100%" stop-color="#93c5fd" stop-opacity="0"/></radialGradient><radialGradient id="w3" cx="50%" cy="76%" r="50%"><stop offset="0%" stop-color="#fde68a" stop-opacity="0.65"/><stop offset="100%" stop-color="#fde68a" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="1200" height="800" fill="#fffbeb"/><rect width="1200" height="800" fill="url(#w1)"/><rect width="1200" height="800" fill="url(#w2)"/><rect width="1200" height="800" fill="url(#w3)"/>`;
}

function businessBody(id) {
  if (id === 'studio-desk-flatlay') {
    return `<rect width="1200" height="800" fill="#f5f0e6"/>`
      + `<rect x="130" y="130" width="520" height="360" rx="22" fill="#334155"/><rect x="154" y="154" width="472" height="296" rx="10" fill="#f8fafc"/>`
      + `<rect x="190" y="196" width="220" height="28" rx="6" fill="#0f766e"/><rect x="190" y="244" width="380" height="16" rx="4" fill="#cbd5e1"/><rect x="190" y="276" width="330" height="16" rx="4" fill="#cbd5e1"/>`
      + `<rect x="740" y="140" width="300" height="400" rx="14" fill="#ffffff" stroke="#d6d3d1" stroke-width="4"/><line x1="780" y1="210" x2="1000" y2="210" stroke="#e7e5e4" stroke-width="4"/><line x1="780" y1="260" x2="1000" y2="260" stroke="#e7e5e4" stroke-width="4"/><line x1="780" y1="310" x2="960" y2="310" stroke="#e7e5e4" stroke-width="4"/>`
      + `<circle cx="960" cy="645" r="82" fill="#ffffff" stroke="#d6d3d1" stroke-width="6"/><circle cx="960" cy="645" r="56" fill="#78350f"/>`
      + `<rect x="180" y="560" width="380" height="110" rx="16" fill="#e2e8f0" stroke="#cbd5e1" stroke-width="4"/>`;
  }
  if (id === 'clean-office-architecture') {
    return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#bae6fd"/><stop offset="100%" stop-color="#f8fafc"/></linearGradient></defs>`
      + `<rect width="1200" height="800" fill="url(#sky)"/>`
      + `<polygon points="140,800 140,170 620,90 620,800" fill="#1e293b"/><polygon points="620,800 620,90 1040,220 1040,800" fill="#334155"/>`
      + Array.from({ length: 7 }, (_, i) => `<line x1="170" y1="${210 + i * 80}" x2="590" y2="${150 + i * 80}" stroke="#38bdf8" stroke-width="10" opacity="0.72"/>`).join('')
      + Array.from({ length: 6 }, (_, i) => `<line x1="650" y1="${230 + i * 85}" x2="1010" y2="${310 + i * 85}" stroke="#94a3b8" stroke-width="8" opacity="0.6"/>`).join('');
  }
  return `<rect width="1080" height="1080" fill="#fef3c7"/>`
    + `<circle cx="540" cy="560" r="290" fill="#fffbeb" stroke="#e7e5e4" stroke-width="12"/>`
    + `<circle cx="540" cy="560" r="205" fill="#78350f"/><circle cx="540" cy="560" r="185" fill="#92400e"/>`
    + `<path d="M460 560 C490 480 590 480 620 560 C590 640 490 640 460 560 Z" fill="#fde68a" opacity="0.88"/>`
    + `<rect x="740" y="520" width="110" height="60" rx="30" fill="#fffbeb" stroke="#e7e5e4" stroke-width="12"/>`;
}

function abstractBody(id) {
  if (id === 'warm-terracotta-abstract') {
    return `<rect width="1080" height="1080" fill="#fdf6ec"/>`
      + `<path d="M180 960 L180 420 A260 260 0 0 1 700 420 L700 960 Z" fill="#c2410c"/>`
      + `<circle cx="760" cy="310" r="165" fill="#f59e0b" opacity="0.9"/>`
      + `<path d="M460 960 L460 590 A210 210 0 0 1 880 590 L880 960 Z" fill="#7c2d12" opacity="0.92"/>`
      + `<path d="M120 740 Q380 600 620 750 T960 720" fill="none" stroke="#1c1917" stroke-width="14" stroke-linecap="round"/>`;
  }
  if (id === 'geometric-bauhaus-shapes') {
    return `<rect width="1080" height="1080" fill="#f8fafc"/>`
      + `<rect x="110" y="110" width="420" height="420" fill="#dc2626"/>`
      + `<circle cx="740" cy="320" r="210" fill="#2563eb"/>`
      + `<polygon points="110,970 530,550 530,970" fill="#eab308"/>`
      + `<rect x="570" y="570" width="400" height="180" rx="90" fill="#0f172a"/>`
      + `<circle cx="770" cy="870" r="95" fill="#10b981"/>`;
  }
  return `<rect width="1080" height="1080" fill="#ecfdf5"/>`
    + `<path d="M540 960 C540 620 520 340 540 120" fill="none" stroke="#065f46" stroke-width="14" stroke-linecap="round"/>`
    + `<path d="M540 760 C340 740 240 610 240 520 C390 520 500 620 540 760 Z" fill="#059669"/>`
    + `<path d="M540 620 C740 600 840 470 840 380 C690 380 580 480 540 620 Z" fill="#10b981"/>`
    + `<path d="M540 460 C360 440 280 320 290 230 C430 240 510 340 540 460 Z" fill="#047857"/>`
    + `<path d="M540 320 C690 290 770 190 760 120 C640 130 560 220 540 320 Z" fill="#34d399"/>`;
}

function textureOrIconBody(id) {
  if (id === 'soft-paper-grain') {
    const lines = Array.from({ length: 24 }, (_, i) => `<line x1="0" y1="${i * 34}" x2="1200" y2="${i * 34}" stroke="#e7e5e4" stroke-width="2" opacity="0.55"/>`).join('');
    return `<defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#faf8f5"/><stop offset="100%" stop-color="#f1ebe1"/></linearGradient></defs><rect width="1200" height="800" fill="url(#pg)"/>${lines}`;
  }
  if (id === 'editorial-grid-pattern') {
    const v = Array.from({ length: 16 }, (_, i) => `<line x1="${i * 80}" y1="0" x2="${i * 80}" y2="800" stroke="#cbd5e1" stroke-width="2"/>`).join('');
    const h = Array.from({ length: 11 }, (_, i) => `<line x1="0" y1="${i * 80}" x2="1200" y2="${i * 80}" stroke="#cbd5e1" stroke-width="2"/>`).join('');
    return `<rect width="1200" height="800" fill="#ffffff"/>${v}${h}<rect x="80" y="80" width="1040" height="640" fill="none" stroke="#94a3b8" stroke-width="3"/>`;
  }
  if (id === 'blueprint-tech-grid') {
    const v = Array.from({ length: 25 }, (_, i) => `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="800" stroke="#38bdf8" stroke-width="${i % 4 === 0 ? 2 : 1}" opacity="${i % 4 === 0 ? 0.45 : 0.22}"/>`).join('');
    const h = Array.from({ length: 17 }, (_, i) => `<line x1="0" y1="${i * 50}" x2="1200" y2="${i * 50}" stroke="#38bdf8" stroke-width="${i % 4 === 0 ? 2 : 1}" opacity="${i % 4 === 0 ? 0.45 : 0.22}"/>`).join('');
    return `<rect width="1200" height="800" fill="#0c4a6e"/>${v}${h}<circle cx="600" cy="400" r="220" fill="none" stroke="#bae6fd" stroke-width="3" stroke-dasharray="12 8"/><rect x="380" y="180" width="440" height="440" fill="none" stroke="#e0f2fe" stroke-width="3"/>`;
  }
  if (id === 'modern-crest-emblem') {
    return `<rect width="800" height="800" fill="#f8fafc"/>`
      + `<path d="M400 100 L650 200 L615 510 C595 620 500 685 400 715 C300 685 205 620 185 510 L150 200 Z" fill="#1e3a8a"/>`
      + `<path d="M400 155 L595 232 L566 492 C550 578 478 632 400 658 C322 632 250 578 234 492 L205 232 Z" fill="none" stroke="#93c5fd" stroke-width="10"/>`
      + `<polygon points="400,250 438,358 552,358 460,425 495,532 400,466 305,532 340,425 248,358 362,358" fill="#fbbf24"/>`;
  }
  return `<rect width="800" height="800" fill="#fffbeb"/>`
    + `<circle cx="400" cy="400" r="290" fill="#92400e"/><circle cx="400" cy="400" r="256" fill="none" stroke="#fde68a" stroke-width="8" stroke-dasharray="14 10"/>`
    + `<path d="M250 440 C250 320 550 320 550 440 L550 510 C550 535 530 555 505 555 L295 555 C270 555 250 535 250 510 Z" fill="#fbbf24"/>`
    + `<line x1="335" y1="365" x2="365" y2="435" stroke="#92400e" stroke-width="10" stroke-linecap="round"/><line x1="400" y1="355" x2="400" y2="435" stroke="#92400e" stroke-width="10" stroke-linecap="round"/><line x1="465" y1="365" x2="435" y2="435" stroke="#92400e" stroke-width="10" stroke-linecap="round"/>`;
}

/** @description Render one curated CC0 stock asset to self-contained SVG markup.
 * @param {string} id Exact stock catalog identifier.
 * @returns {string} Valid standalone SVG markup (zero external URLs or scripts). */
export function renderStockSvg(id) {
  const item = getStockItem(id);
  if (!item) throw new TypeError(`Unknown stock image: ${id}`);
  if (item.category === 'landscapes') return wrapSvg(item.width, item.height, landscapeBody(item.id));
  if (item.category === 'backgrounds') return wrapSvg(item.width, item.height, backgroundBody(item.id));
  if (item.category === 'business') return wrapSvg(item.width, item.height, businessBody(item.id));
  if (item.category === 'abstract') return wrapSvg(item.width, item.height, abstractBody(item.id));
  return wrapSvg(item.width, item.height, textureOrIconBody(item.id));
}
