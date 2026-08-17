// Popup: prüft, ob der aktive Tab eine Willhaben-Immobiliensuche ist,
// und öffnet die Karte in einem neuen Tab. Die eigentliche Arbeit
// (Ergebnisse nachladen, Karte zeichnen) passiert in map.html/map.js.

const SEARCH_RE = /^https:\/\/www\.willhaben\.at\/iad\/immobilien\//i;
// Detailseiten sehen so aus: /iad/immobilien/d/haus-kaufen/...
const DETAIL_RE = /^https:\/\/www\.willhaben\.at\/iad\/immobilien\/d\//i;

const description = document.getElementById('description');
const container = document.getElementById('btncontainer');

function showButton(searchUrl) {
  description.textContent = 'Alle Treffer dieser Suche werden geladen und auf einer Karte angezeigt.';
  const btn = document.createElement('button');
  btn.className = 'button';
  btn.textContent = 'Karte öffnen';
  btn.addEventListener('click', () => {
    const url = chrome.runtime.getURL('map.html') + '?src=' + encodeURIComponent(searchUrl);
    chrome.tabs.create({ url });
    window.close();
  });
  container.appendChild(btn);
}

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab && tab.url ? tab.url : '';

  if (!SEARCH_RE.test(url)) {
    description.textContent =
      'Gehe auf eine Willhaben-Immobiliensuche (Ergebnisliste), dann erscheint hier ein Button.';
    return;
  }
  if (DETAIL_RE.test(url)) {
    description.textContent =
      'Das ist eine Detailseite. Gehe zurück zur Ergebnisliste, dann erscheint hier ein Button.';
    return;
  }
  showButton(url);
})();
