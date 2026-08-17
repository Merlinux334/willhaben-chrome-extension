# <img src="public/icons/icon128.png" width="45" align="left"> Willhaben-Immo-Karte

Diese Chrome-Erweiterung erweitert die Willhaben-Immobiliensuche mit der Möglichkeit, die Angebote auf einer Karte in einem extra Tab anzuzeigen. In dem neuen Tab werden **alle** Anzeigen der Suche auf einmal geladen (keine Seiten zum durchklicken).
Wenn die Erweiterung eine Immobiliensuche auf der Seite `willhaben.at/iad/immobilien` erkennt, zeigt sie im Popup einen Button "Karte öffnen" an.

In der Karte:

* Farbe der Punkte = Preisklasse (Legende links unten)
* Klick auf einen Punkt zeigt Bild, Preis, Preis/m², Wohnfläche, Zimmer, Grundfläche, Ort und Anbieter, dazu einen Link auf das Inserat
* Zusatzfilter (Preis von/bis, Wohnfläche ab, nur Privatanbieter) wirken sofort, ohne neu zu laden


## Installation

Die Erweiterung muss manuell installiert werden:

1. Lade das [Release](https://github.com/Merlinux334/willhaben-chrome-extension/releases/download/0.3/Willhaben-ImmoMap.zip) herunter und entpacke es auf dem lokalen System.
2. Öffne Chrome und lade `chrome://extensions`.
3. Aktivieren des Entwicklermodus in der oberen rechten Ecke.
4. Klicke auf "Load unpacked" und navigieren zu dem Ordner, in dem das Repository entpackt wurde.
5. Wähle den Ordner aus und klicke auf "Öffnen". Die Erweiterung sollte nun in der Liste der Chrome-Erweiterungen erscheinen.

Der Entwicklermodus kann wieder deaktiviert werden, nachdem die Erweiterung installiert wurde. Die Erweiterung bleibt weiterhin aktiv.

## Entwicklung

```
npm install
npm run build     # baut nach build/ und erzeugt build/Willhaben-ImmoMap.zip
npm run watch
```

Willhaben rendert die Suchergebnisse serverseitig mit Next.js; die kompletten
Daten inklusive `COORDINATES` stecken als JSON im `<script id="__NEXT_DATA__">`
der Suchseite. `src/map.js` ruft die Suche mit `rows=200&page=N` erneut ab und
liest dieses JSON aus (`extractSearchResult()`). Ändert Willhaben den
Seitenaufbau, ist das die Stelle, die angepasst werden muss – die Karte zeigt
in dem Fall einen entsprechenden Fehler an.

Grenzen: maximal 25 Seiten à 200 Treffer (= 5000 Objekte), darüber wird
abgeschnitten und in der Kopfzeile ein Hinweis angezeigt. Inserate ohne
Koordinaten (ca. 2 %) lassen sich nicht darstellen.
