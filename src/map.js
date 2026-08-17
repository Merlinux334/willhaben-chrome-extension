// Lädt alle Seiten einer Willhaben-Immobiliensuche und zeichnet die Treffer
// auf eine Leaflet-Karte. Läuft komplett in dieser Extension-Seite -- kein
// Service Worker, kein Content Script (beides war in v0.1 die Fehlerquelle).

const ROWS_PER_PAGE = 200;   // Maximum, das Willhaben pro Seite liefert
const MAX_PAGES = 25;        // Sicherheitsnetz: max. 5000 Objekte
const PAGE_DELAY_MS = 150;   // kleine Pause zwischen den Requests

const $ = (id) => document.getElementById(id);
const overlay = $('overlay');

let map;
let markerLayer;
let allAds = [];
let priceBreaks = [];

/* ---------- Willhaben-Daten ---------- */

function buildPageUrl(srcUrl, page) {
  const u = new URL(srcUrl);
  u.searchParams.set('rows', String(ROWS_PER_PAGE));
  u.searchParams.set('page', String(page));
  u.searchParams.delete('isNavigation');
  return u.toString();
}

// Die Suchergebnisse stecken im __NEXT_DATA__-JSON der Seite.
function extractSearchResult(html) {
  const start = html.indexOf('<script id="__NEXT_DATA__"');
  if (start === -1) return null;
  const end = html.indexOf('</script>', start);
  if (end === -1) return null;
  const block = html.slice(start, end);
  const first = block.indexOf('{');
  const last = block.lastIndexOf('}');
  if (first === -1 || last <= first) return null;
  try {
    const data = JSON.parse(block.slice(first, last + 1));
    return data?.props?.pageProps?.searchResult || null;
  } catch (err) {
    console.error('JSON konnte nicht gelesen werden:', err);
    return null;
  }
}

async function fetchSearchResult(url) {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' bei ' + url);
  return extractSearchResult(await res.text());
}

const attr = (a, name) => {
  const found = a.attributes?.attribute?.find((x) => x.name === name);
  return found && found.values && found.values.length ? found.values[0] : null;
};

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

function toAd(a) {
  const coords = attr(a, 'COORDINATES');
  if (!coords) return null;
  const [lat, lng] = coords.split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const seoUrl = attr(a, 'SEO_URL');
  const shareLink = a.contextLinkList?.contextLink?.find((x) => x.id === 'iadShareLink')?.uri;
  const detailUrl = seoUrl
    ? 'https://www.willhaben.at/iad/' + seoUrl.replace(/^\//, '')
    : shareLink || null;

  return {
    id: attr(a, 'ADID') || a.id,
    lat,
    lng,
    title: attr(a, 'HEADING') || a.description || 'Ohne Titel',
    price: num(attr(a, 'PRICE')),
    priceText: attr(a, 'PRICE_FOR_DISPLAY') || 'Preis auf Anfrage',
    pricePerSqm: attr(a, 'PRICE/SQUARE_METER_FOR_DISPLAY_WITH_UNIT'),
    livingArea: num(attr(a, 'ESTATE_SIZE/LIVING_AREA') ?? attr(a, 'ESTATE_SIZE')),
    plotArea: num(attr(a, 'FREE_AREA/FREE_AREA_AREA_TOTAL')),
    rooms: num(attr(a, 'NUMBER_OF_ROOMS')),
    type: attr(a, 'PROPERTY_TYPE'),
    postcode: attr(a, 'POSTCODE'),
    location: attr(a, 'LOCATION'),
    district: attr(a, 'DISTRICT'),
    state: attr(a, 'STATE'),
    isPrivate: attr(a, 'ISPRIVATE') === '1',
    seller: attr(a, 'ORGNAME'),
    image: a.advertImageList?.advertImage?.[0]?.thumbnailImageUrl
      || a.advertImageList?.advertImage?.[0]?.mainImageUrl
      || null,
    detailUrl
  };
}

async function loadAll(srcUrl, onProgress) {
  const first = await fetchSearchResult(buildPageUrl(srcUrl, 1));
  if (!first) throw new Error('NO_DATA');

  const found = first.rowsFound || 0;
  const pages = Math.min(Math.ceil(found / ROWS_PER_PAGE) || 1, MAX_PAGES);
  const results = [first];
  onProgress(1, pages, found);

  for (let p = 2; p <= pages; p++) {
    await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
    try {
      const r = await fetchSearchResult(buildPageUrl(srcUrl, p));
      if (r) results.push(r);
    } catch (err) {
      console.warn('Seite ' + p + ' übersprungen:', err);
    }
    onProgress(p, pages, found);
  }

  const ads = results
    .flatMap((r) => r.advertSummaryList?.advertSummary || [])
    .map(toAd)
    .filter(Boolean);

  // Doppelte (durch verschobene Paginierung) entfernen
  const seen = new Set();
  const unique = ads.filter((a) => (seen.has(a.id) ? false : seen.add(a.id)));

  return { ads: unique, found, pages, truncated: found > pages * ROWS_PER_PAGE };
}

/* ---------- Karte ---------- */

const COLORS = ['#2c7bb6', '#5fb0c4', '#ffcc44', '#f08a3c', '#d7191c'];

function computeBreaks(ads) {
  const prices = ads.map((a) => a.price).filter((p) => p != null).sort((a, b) => a - b);
  if (prices.length < 5) return [];
  return [0.2, 0.4, 0.6, 0.8].map((q) => prices[Math.floor(prices.length * q)]);
}

function colorFor(price) {
  if (price == null || !priceBreaks.length) return '#888';
  let i = 0;
  while (i < priceBreaks.length && price >= priceBreaks[i]) i++;
  return COLORS[i];
}

const fmtEur = (n) => '€ ' + Math.round(n).toLocaleString('de-AT');

function renderLegend() {
  if (!priceBreaks.length) return;
  const bounds = [null, ...priceBreaks, null];
  const rows = [];
  for (let i = 0; i < COLORS.length; i++) {
    const lo = bounds[i];
    const hi = bounds[i + 1];
    let label;
    if (lo == null) label = 'bis ' + fmtEur(hi);
    else if (hi == null) label = 'ab ' + fmtEur(lo);
    else label = fmtEur(lo) + ' – ' + fmtEur(hi);
    rows.push(
      '<div class="legend-row"><span class="legend-dot" style="background:' +
      COLORS[i] + '"></span>' + label + '</div>'
    );
  }
  $('legendItems').innerHTML = rows.join('');
  $('legend').classList.remove('hidden');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function popupHtml(ad) {
  const meta = [];
  if (ad.livingArea) meta.push(ad.livingArea + ' m² Wohnfläche');
  if (ad.rooms) meta.push(ad.rooms + ' Zimmer');
  if (ad.plotArea) meta.push(ad.plotArea + ' m² Grund');
  const place = [ad.postcode, ad.location].filter(Boolean).join(' ');
  const line2 = [place, ad.district && ad.district !== ad.location ? 'Bez. ' + ad.district : null]
    .filter(Boolean).join(' · ');

  return (
    '<div class="pop">' +
      (ad.image ? '<img src="' + esc(ad.image) + '" alt="" loading="lazy">' : '') +
      '<div class="pop-body">' +
        '<div class="pop-price">' + esc(ad.priceText) +
          (ad.pricePerSqm ? ' <span style="color:#888;font-weight:400;font-size:11px">(' + esc(ad.pricePerSqm) + ')</span>' : '') +
        '</div>' +
        '<div class="pop-title">' + esc(ad.title) + '</div>' +
        '<div class="pop-meta">' +
          (ad.type ? esc(ad.type) + '<br>' : '') +
          (meta.length ? esc(meta.join(' · ')) + '<br>' : '') +
          (line2 ? esc(line2) + '<br>' : '') +
          esc(ad.isPrivate ? 'Privat' : (ad.seller || 'Gewerblich')) +
        '</div>' +
        (ad.detailUrl
          ? '<a class="pop-link" href="' + esc(ad.detailUrl) + '" target="_blank" rel="noreferrer">Auf Willhaben ansehen →</a>'
          : '') +
      '</div>' +
    '</div>'
  );
}

function currentFilter() {
  const min = parseFloat($('fPriceMin').value);
  const max = parseFloat($('fPriceMax').value);
  const area = parseFloat($('fAreaMin').value);
  const onlyPrivate = $('fPrivate').checked;
  return (ad) => {
    if (Number.isFinite(min) && (ad.price == null || ad.price < min)) return false;
    if (Number.isFinite(max) && (ad.price == null || ad.price > max)) return false;
    if (Number.isFinite(area) && (ad.livingArea == null || ad.livingArea < area)) return false;
    if (onlyPrivate && !ad.isPrivate) return false;
    return true;
  };
}

function draw(fit) {
  const visible = allAds.filter(currentFilter());
  markerLayer.clearLayers();

  visible.forEach((ad) => {
    const m = L.circleMarker([ad.lat, ad.lng], {
      radius: 7,
      color: '#333',
      weight: 1,
      opacity: 0.7,
      fillColor: colorFor(ad.price),
      fillOpacity: 0.85
    });
    m.bindPopup(() => popupHtml(ad), { maxWidth: 360, minWidth: 330 });
    m.bindTooltip(ad.priceText, { direction: 'top' });
    markerLayer.addLayer(m);
  });

  $('count').textContent = visible.length.toLocaleString('de-AT');
  if (fit) fitToMarkers(visible);
}

// Zoomt auf den Kern der Treffer: einzelne Ausreißer (z. B. Objekte im
// Ausland) würden sonst die halbe Welt ins Bild holen.
function fitToMarkers(ads) {
  const list = ads || allAds.filter(currentFilter());
  if (!list.length) return;

  const q = (values, p) => values[Math.min(values.length - 1, Math.floor(values.length * p))];
  const lats = list.map((a) => a.lat).sort((a, b) => a - b);
  const lngs = list.map((a) => a.lng).sort((a, b) => a - b);
  const bounds = list.length >= 20
    ? L.latLngBounds([q(lats, 0.02), q(lngs, 0.02)], [q(lats, 0.98), q(lngs, 0.98)])
    : L.latLngBounds(list.map((a) => [a.lat, a.lng]));

  map.fitBounds(bounds, { padding: [40, 40] });
}

function showError(html) {
  overlay.classList.remove('hidden');
  overlay.classList.add('error');
  $('overlayText').innerHTML = html;
  $('overlaySub').textContent = '';
}

/* ---------- Start ---------- */

async function start() {
  const srcUrl = new URLSearchParams(location.search).get('src');
  if (!srcUrl) {
    showError('Keine Suche übergeben. Bitte die Karte über das Extension-Icon auf einer Willhaben-Suchseite öffnen.');
    return;
  }
  $('srcLink').href = srcUrl;

  map = L.map('map', { preferCanvas: true }).setView([47.6, 13.4], 7);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap-Mitwirkende'
  }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);

  try {
    const { ads, found, truncated } = await loadAll(srcUrl, (page, pages, total) => {
      $('overlayText').textContent = 'Seite ' + page + ' von ' + pages + ' wird geladen …';
      $('overlaySub').textContent = total.toLocaleString('de-AT') + ' Treffer in dieser Suche';
    });

    if (!ads.length) {
      showError(found
        ? 'Es wurden ' + found + ' Treffer gefunden, aber keiner davon hat Koordinaten.'
        : 'Diese Suche hat keine Treffer.');
      return;
    }

    allAds = ads;
    priceBreaks = computeBreaks(ads);
    renderLegend();
    $('total').textContent = ads.length.toLocaleString('de-AT');
    if (truncated) {
      $('note').textContent = 'geladen: die ersten ' + (MAX_PAGES * ROWS_PER_PAGE).toLocaleString('de-AT') +
        ' von ' + found.toLocaleString('de-AT') + ' Treffern – Suche enger fassen';
    }
    draw(true);
    overlay.classList.add('hidden');
  } catch (err) {
    console.error(err);
    if (err.message === 'NO_DATA') {
      showError('Die Suchergebnisse konnten nicht ausgelesen werden.<br>' +
        'Vermutlich hat Willhaben den Seitenaufbau geändert – dann muss <code>extractSearchResult()</code> in map.js angepasst werden.');
    } else {
      showError('Fehler beim Laden: ' + esc(err.message));
    }
  }
}

['fPriceMin', 'fPriceMax', 'fAreaMin'].forEach((id) =>
  $(id).addEventListener('change', () => draw(false)));
$('fPrivate').addEventListener('change', () => draw(false));
$('fit').addEventListener('click', () => fitToMarkers());
$('reload').addEventListener('click', () => location.reload());

start();
