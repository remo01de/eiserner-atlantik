# Eiserner Atlantik – Version 2 (Tablet-Edition)

Touch-optimierte Version des Typ-VII-C-U-Boot-Simulators für iPads und Android-Tablets – **100 % Bedienung mit den Fingern, ohne Maus und ohne Tastatur**.

Version 1 (`../frontend/`) bleibt vollständig unberührt.

## Starten

### Lokal & im WLAN direkt am Tablet testen

```bash
cd frontend-tablet
npm install
npm run dev
```

Der Dev-Server startet auf **Port 5174** mit `--host` und zeigt direkt die lokale WLAN-Adresse (z. B. `http://192.168.x.x:5174`), die du auf dem iPad oder Android-Tablet im Browser öffnen kannst. Optional kannst du die App über **„Zum Home-Bildschirm hinzufügen“** als Vollbild-PWA installieren.

API-Aufrufe unter `/api` werden automatisch an das bestehende Backend auf `http://localhost:3080` weitergeleitet (das Spiel läuft aber auch komplett offline ohne Backend).

### Tests & Produktions-Build

```bash
cd frontend-tablet
npm test
npm run build
```

## Neuerungen in Version 2 (Tablet)

- **Permanente Fahrstand-Schublade (`HelmDrawer`)**: Auf jeder Station über den großen **Fahrstand**-Button in der unteren Leiste erreichbar – enthält drehbaren Finger-Kreiselkompass (mit `±1° / ±10° / ±30°` Gedrückthalten), ziehbaren Tiefenmesser mit großen Vorwahltasten, Maschinentelegraf und Vorratsanzeige. Per Wischgeste nach links oder Tippen daneben schließbar.
- **Multi-Touch-Seekarte (`MapStation`)**: 2-Finger-Pinch-to-Zoom, 1-Finger-Verschieben und 4 eindeutige Karten-Werkzeuge (**Karte**, **Wegpunkt**, **Lineal**, **Abfangen**) statt Rechtsklick/Mausrad.
- **Touch-Optik (`OpticView` / Brücke / Sehrohr / 8,8-cm-Geschütz)**: 1-Finger-Schwenken, 2-Finger-Pinch für Zoom/Fernglas, Daumen-Feinsteuerung unten mittig (mit Gedrückthalten) sowie große Schieberegler und Schritt-Tasten für Stadimeter und Geschütz-Entfernung.
- **Touch-TVhRe, Horchraum & Funk/KTB**: Vergrößerte Drehregler mit Gedrückthalten-`+/−`, Finger-Scrubbing auf dem Peilschreiber, hochformat-taugliche Layouts und mindestens 44–48 px große Touch-Flächen.
- **PWA & Safe-Area**: Vollbild-Web-App-Manifest, Safe-Area-Padding für iPad/Android-Ränder, unterdrücktes Browser-Rubberbanding und dezentes haptisches Feedback (wo unterstützt).
