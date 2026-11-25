# Eiserner Atlantik

Historische Echtzeit-U-Boot-Simulation (Typ VII C, Nordatlantik 1941). Stand: **Meilenstein 1–4**.

## Starten

**Komplett mit Docker** (Frontend über Nginx, API, PostgreSQL 16):

```bash
docker compose up --build          # http://localhost:8080 · API :3080 · DB :5432
DB_PORT=55432 docker compose up -d # falls 5432 schon belegt ist (auch API_PORT, WEB_PORT)
```

Das Datenbank-Passwort kommt aus `POSTGRES_PASSWORD`, Standard ist `bitte-aendern`. Für mehr als lokales Spielen bitte setzen.

**Entwicklung:**

```bash
docker compose up -d db api        # oder: cd backend && DATABASE_URL=postgres://… npm start
cd frontend && npm install && npm run dev   # http://localhost:5173, /api wird an :3080 weitergereicht
cd frontend && npm test            # Vitest: Mathematik, Simulation, Waffen, Geleitschutz, Feindfahrt
cd backend && npm test             # node:test + supertest gegen pg-mem (ohne Docker)
```

Die CI (`.github/workflows/ci.yml`) führt bei jedem Push auf `main` und bei Pull Requests beide Testsuiten aus, baut das Frontend und die Docker-Images.

Ohne Backend läuft das Spiel vollständig. Spielstände liegen dann nur im Browser, und die Bestenliste ist nicht verfügbar.

## Umfang

| Bereich | Stand |
|---|---|
| Vue 3 + Quasar (Dark) + Pinia, Statusleiste, Kommandoleiste, Tastatur (F1–F6, T, P, S, Leertaste) | fertig |
| `GameLoop.js`: Zeitraffer 1x/10x/60x/500x/Pause, Teilschritte ≤ 5 s, Rückstufung auf 1x bei neuem Kontakt | fertig |
| `PhysicsEngine.js`: Ruder, Fahrtstufen, Tauchen (Alarm 1,25 m/s), Diesel/Batterie, Druckschaden ab 160 m | fertig |
| F1 Seekarte: Küsten (Natural Earth 1:50 Mio.), Marinequadrate mit 9×9 Unterquadraten, Wegpunkte, Lineal, Koppel-Vektor/Abfangkurs, BdU-Markierungen | fertig |
| `AiDirector.js`: Geleitzüge HX/SC/ON/OG/HG mit 6–18 Dampfern in 3–4 Kolonnen + 2–5 Bewachern, Zickzack, Einzelfahrer, Wetter | fertig |
| F6 Funkraum: verschlüsselte Funksprüche (Schlüsselgruppen) → entschlüsseln → auf Karte markieren; Standortmeldung; KTB; Versenkungsliste | fertig |
| Sicht- und Horchmodell (4.3), Tag/Nacht aus echtem Sonnenstand | fertig |
| F2 Brücke (3D): 360° per Maus, Fernglas 8x mit Strichplatte (B), Seegang bewegt die Kamera | fertig |
| F3 Angriffssehrohr: Okularmaske, Gradskala, Fadenkreuz, Zoom 1,5x/6x, Höhenregler, Überspülung bei Seegang, Stadimeter-Doppelbild | fertig |
| F4 TVhRe über Sehrohr (getaucht) bzw. UZO (aufgetaucht): Drehregler, Rohrwahl I–V, Tiefe 2–10 m, Lampen Bereit/Flutet/Leer, Feuerknopf | fertig |
| Torpedos G7a/G7e: Ausstoß, Eindrehen, Treffer am Rumpf, Unterlaufen bei zu großer Tiefe, Versager, Laufstrecke, Nachladen aus der Reserve | fertig |
| Schäden: Treffer → Nachzügler oder Untergang mit Schlagseite, Feuer, Rauch; BRT-Gutschrift, Versenkungsliste | fertig |
| Three.js-Szene: Ozean-Shader, Himmel nach Sonnenstand, Nebel nach Sichtweite, prozedurale Schiffe (7 Typen), Explosionen, Blasenbahn G7a | fertig |
| Deckgeschütz 8,8 cm (F2, Taste G): Bedienung an Deck, Visier mit Entfernungseinstellung, Ballistik mit Streuung, Aufschlagbeobachtung, 220 Schuss | fertig |
| F5 Horchraum: drehbares GHG mit Hörstrahl ±8°, Peilschreiber (Peilung über Zeit), Ansprache und Trend, ASDIC-Warnung, Ton je Quelle | fertig |
| Geleitschutz-KI PATROL → INVESTIGATE → ATTACK → RETURN mit ASDIC, Wasserbomben, Geschützfeuer | fertig |
| Schadensmodell U-Boot: Druckkörper, Wassereinbruch, Durchsacken, sinkende Zerstörtiefe, Leckwehr | fertig |
| Backend: Express (3080) + PostgreSQL 16, Speichern/Laden, Feindfahrt verbuchen, Bestenliste; Docker Compose + Nginx | fertig |
| Einlaufen in einen Stützpunkt: Feindfahrt-Abschluss, drei Wochen Werftzeit, neue Fahrt | fertig |
| Prozedurale Soundkulisse (Diesel, E-Maschine, See, Morse, Alarm, Ausstoß, Detonation, ASDIC, Wasserbomben, Horchkanal) | fertig |
| Spielstand | Server (wenn erreichbar) und localStorage |

### Angriff in Kürze

1. Auf Sehrohrtiefe gehen (P), Sehrohr ausfahren, F4.
2. Ziel ins Fadenkreuz drehen. Entfernung mit dem Stadimeter messen (R, Mausrad), dann Enter: Peilung (+ Entfernung) gehen an den TVhRe.
3. Zielkurs und Zielfahrt an den Drehreglern schätzen. Alternativ übernimmt **A** die exakten Daten des Ziels im Fadenkreuz (Hilfe).
4. Rohr wählen, fluten (20 s), Tiefe unter dem Tiefgang des Ziels wählen. Bewacher gehen nur ~3,5 m tief!
5. Leertaste. Der Rechner führt die Lösung per Koppelrechnung weiter, solange Kurs und Fahrt stimmen.

Nachts lässt sich aufgetaucht mit der UZO angreifen (F4 über Wasser).

### Deckgeschütz

1. Aufgetaucht F2, **G** schaltet auf das Geschützvisier. „Geschützbedienung an Deck“ dauert 45 s; bei mehr als 3 m Seegang geht es nicht.
2. Ziel ins Fadenkreuz drehen, **E** schätzt die Entfernung (± 8 %), ↑↓ oder Mausrad stellen das Visier nach.
3. Leertaste feuert (alle 5 s). Jeder Aufschlag wird beobachtet: „kurz, ca. 75 m“, „weit“, „links/rechts vorbei“ oder „Treffer“. Danach das Visier korrigieren.
4. Achteraus (± 30°) verdeckt der Turm das Schussfeld, dann das Boot andrehen.

Mündungsfeuer und Knall verraten das Boot sofort, Geleitboote im Umkreis von 12 sm (nachts 8 sm) laufen an. Das Geschütz ist für Einzelfahrer und angeschlagene Nachzügler gedacht und spart Torpedos. Alarmtauchen mit Bedienung an Deck verzögert das Tauchen um 15 s.

### Überleben

- Nach einem Treffer laufen bis zu drei Bewacher dorthin, wo der Torpedo abgefeuert wurde. Der G7a verrät den Abschussort durch seine Blasenbahn (Fehler ~0,4 sm), der G7e kaum (~1,5 sm).
- Jede **Standortmeldung** wird angepeilt (HF/DF): Geleitboote im Umkreis von 60 sm suchen dann rund 2 sm um den Sendeort.
- **ASDIC** ortet nur getauchte Boote, im Kegel ±20° bis 3,5 sm. Unter etwa 180 m Abstand (bzw. 1,2 × Tauchtiefe) reißt die Ortung ab, der Zerstörer wirft dann auf den vorausberechneten Ort. Wer im letzten Moment hart dreht und Fahrt aufnimmt, entkommt dem Muster.
- Wasserbomben sinken mit 3 m/s auf eine geschätzte Tiefe (±20 m). Unter 7 m Abstand ist eine Bombe tödlich, bis 60 m verursacht sie Schäden.
- Mehr als 4 kn getaucht hört das Horchgerät der Bewacher auf 1,5 sm. Schleichfahrt ist leise, braucht aber Zeit.
- **Wassereinbruch** macht das Boot schwer. Bei wenig Fahrt sackt es durch, und ein angeschlagener Druckkörper hält weniger Tiefe aus. Anblasen (S) wirkt immer.
- Ein aufgetauchtes Boot wird am Tag aus bis zu ~60 % der normalen Sichtweite gesichtet und beschossen. Nachts ist es fast unsichtbar.

## Festgelegte Formeln

Im PRD waren die Formelblöcke leer. Diese Annahmen sind umgesetzt (`engine/uboatSpecs.js`, `utils/ballistics.js`):

**Verbrauch pro Spielstunde (Prozent)**
- Diesel: `d(v) = 0,02 + 9,76·10⁻⁵·|v|³`, beim Laden `+0,04` → ca. 8 500 sm Reichweite bei 10 kn
- Laden: Batterie `+8 %/h` (bei AK nur `+2 %/h`)
- Batterie (getaucht): `b(v) = 0,4 + 0,12·|v|³` → ca. 43 h bei 2,5 kn, ca. 1,9 h bei 7,6 kn

**Sichtweite**
- `D_vis = D_base · (1 − 0,85·F) · M`
- `D_base`: Tag 14 sm, Dämmerung 6 sm (Sonne 0° bis −12°), Nacht 2,5 sm; stetig interpoliert
- `M_Profil` (wie gut das eigene Boot gesehen wird): aufgetaucht 1,0, Sehrohr ausgefahren 0,22, sonst 0
- Eigener Ausguck: aufgetaucht 1,0, Sehrohr 0,75; Geleitzüge sind wegen der Rauchfahnen 1,3× weiter zu sehen

**Torpedo-Vorhaltrechner**
- Lagewinkel: `α = normalize180(Peilung(Ziel→Boot) − ψ_T)` (negativ = Backbordseite)
- Vorhalt über den Sinussatz: `δ = asin(v_T · sin|α| / v_P)`, Gyro-Winkel `γ = (β ± δ) − eigener Kurs`
- Laufstrecke: `R · sin|α| / sin(180° − |α| − δ)`; ein Test prüft das gegen eine numerische Abfangrechnung

**Torpedoschuss mit Rohrparallaxe**: Der Torpedo läuft 35 m geradeaus und dreht dann mit 12°/s auf den Schusswinkel ein. Bei großen Winkeln versetzt das den Laufbeginn um über 100 m. Der Rechner (`solveWithTurn` in `engine/TorpedoSystem.js`) iteriert deshalb über den Drehkreis. Versager-Quote: G7a 8 %, G7e 15 %. Torpedos sind erst nach 300 m scharf.

**Stadimeter**: `R = Masthöhe / tan θ`. Die Masthöhe kommt aus der Zielansprache (Erkennungsbuch) oder ist eine Annahme von 30 m.

**Geleitschutz-Annahmen** (`engine/EscortAI.js`): Ausguck-Prüfung alle 5 s, Treffer-Wahrscheinlichkeit des Pings `0,65 · (1 − (d/3,5)²) · (0,55 + 0,45 · |sin Lage|)`, bei mehr als 3 m Seegang × 0,6, unter 120 m × 0,75. Angriffe laufen mit 15 kn, Suchen mit bis zu 24 kn (Korvetten max. 16 kn). Muster aus 6–10 Bomben im Abstand von 4 s, 40 Bomben je Bewacher, Suche höchstens 50 min und bis 22 sm vom Geleitzug.

**Wassereinbruch**: Absinken `0,004 m/s je t/h`. Die Tiefenruder heben `0,5 m/s · clamp(v/4 kn, 0,25, 1)`. Die Leckwehr dichtet `max(3, 25 %)` t/h pro Stunde ab, aufgetaucht dreimal so schnell. Zerstörtiefe `160 m · (0,55 + 0,45 · Rumpf %)`.

**Deckgeschütz** (`engine/DeckGun.js`): Mündungsgeschwindigkeit 760 m/s, im Mittel 600 m/s Flug. Fallwinkel `atan(1,6 · g · R / (2 v₀²))` (≈ 1,8° auf 2 km). Treffer, wenn die fallende Granate auf Höhe des Schiffs noch unter Freibord + 6 m liegt. Streuung 1σ: Entfernung `1,2 % · R + 15 m`, Seite 0,25°, jeweils × Seegang × Dämmerung/Nacht × eigene Fahrt über 8 kn. Ein Treffer richtet 0,05–0,1 Schaden an (Torpedo 0,55–1,1), mit 12 % Brandgefahr; ein kleiner Frachter braucht etwa 8–12 Treffer.

**Marinequadrate**: Vereinfachtes Raster mit 8×8 Großquadraten zu je 3,25° × 6,5°, Unterquadrate 11–99 (Zeile/Spalte). Die bekannten Quadrate (AE, AF, AK, AL, AM, AN, BC, BD, BE, BF) liegen ungefähr an ihrer historischen Stelle, das Raster ist aber nicht das Original-Gradnetz.

## API

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/health` | Erreichbarkeit inkl. Datenbank |
| POST | `/api/saves` | `{ captainName, patrolNumber, marineGrid, stateJson }` → `201 { id, updatedAt }` (die letzten 5 je Kapitän bleiben) |
| GET | `/api/saves/:captainName` | `{ id, stateJson, updatedAt, patrolNumber, marineGrid }` oder `404` |
| POST | `/api/patrol/complete` | `{ captainName, sunkShips: [{ name, type, brt, grid }] }` → `201 { totalBrt, patrolsCompleted, … }` |
| GET | `/api/leaderboard` | Top 20 `[{ rank, captainName, totalBrt, shipsSunk, patrolsCompleted }]` |

Das Schema in `backend/src/db/schema.sql` entspricht PRD 6.2. Ergänzt sind `IF NOT EXISTS`, ein eindeutiger Index auf `captains.name` (die API identifiziert Kapitäne über den Namen) und Indizes für die Abfragen. Die API spielt das Schema beim Start selbst ein.

## Struktur

```
frontend/src/
  engine/   GameLoop, PhysicsEngine, AiDirector, SensorSystem, Radio, MapRenderer, AudioEngine, uboatSpecs,
            TorpedoSystem, DamageSystem, EscortAI, acoustics, optics, shipPositions, events, ThreeSceneManager
  engine/three/  ocean, sky, waves, shipModels, effects
  stores/   gameStore.js (Pinia, Datenmodell nach PRD 6.1 + Kontakte, Logbuch, Director-Zustand)
  utils/    geo, marineGrid, ballistics, astro, format
  data/     coastline, ports, routes, ships
  components/hud, components/stations, components/layout, components/optics, components/tdc, components/three
  services/ api.js (REST-Client, fällt auf lokal zurück)
frontend/tests/  utils, simulation, weapons, escorts, patrol
backend/src/     server.js, app.js, routes/api.js, db/{pool.js, schema.sql}
backend/test/    api.test.js
docker-compose.yml, frontend/Dockerfile + nginx.conf, backend/Dockerfile
```

Im Dev-Server ist der Store zum Debuggen als `window.__store` erreichbar.
