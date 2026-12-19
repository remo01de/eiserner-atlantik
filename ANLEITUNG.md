# Eiserner Atlantik – Kommandanten-Handbuch (Typ VII C)

Willkommen an Bord von **U-604**, einem deutschen Unterseeboot vom **Typ VII C** im Nordatlantik (1941). Dein Auftrag: alliierte Geleitzüge und Einzelfahrer aufspüren, Tonnage (BRT) versenken, mit Diesel und Batterie haushalten und das Boot sicher in einen Stützpunkt (z. B. Lorient, Brest, St. Nazaire, Bergen) zurückbringen.

---

## 1. Gefechtsstationen & Steuerung

| Taste | Station / Befehl | Funktion |
| :--- | :--- | :--- |
| **`F1`** | **Kartentisch** | Atlantik-Seekarte, Marinequadrate, Kreiselkompass, Maschinentelegraf, Tiefenmesser, Vorräte, Wegpunkte, Koppel-Vektor |
| **`F2`** | **Brücke / Deckgeschütz** | 3D-Ausguck über Wasser, Fernglas (`B`), Umschalten auf 8,8-cm-Deckgeschütz (`G`) |
| **`F3`** | **Angriffssehrohr** | 3D-Sehrohr auf 9–14 m Tiefe, Zoom `1,5x / 6x` (`Z`), Stadimeter-Entfernungsmesser (`R`) |
| **`F4`** | **TVhRe (Vorhaltrechner)** | Optik (getaucht Sehrohr, aufgetaucht UZO) + mechanischer Torpedovorhaltrechner & Rohre I–V |
| **`F5`** | **Horchraum (GHG)** | Gruppenhorchgerät (getaucht bis 5 kn, 25 sm Reichweite), Peilschreiber, ASDIC-Ping-Anzeige |
| **`F6`** | **Funk / KTB** | BdU-Funksprüche entschlüsseln, auf der Karte markieren, Standortmeldung senden, Kriegstagebuch & Versenkungsliste |
| **`T`** | **Alarmtauchen** | Schnelltauchen auf 40 m (`1,25 m/s`) |
| **`P`** | **Sehrohrtiefe** | Boot auf 12 m einsteuern |
| **`S`** | **Auftauchen** | Anblasen auf 0 m (wirkt auch bei schwerem Wassereinbruch!) |
| **`L`** | **Rotlicht** | Gefechts-/Nachtbeleuchtung in der Zentrale umschalten |
| **`Leertaste`** | **Feuer** | Torpedo aus gewähltem klarem Rohr (oder 8,8-cm-Geschütz im Geschützmodus) |

### Kartentisch-Bedienung (`F1`)
- **Linksklick**: Wegpunkt setzen (Klick auf vorhandenen Wegpunkt löscht ihn; Land wird automatisch geblockt).
- **Ziehen (links)**: Karte verschieben · **Mausrad**: Zoomen.
- **Rechtsklick ins freie Wasser / Ziehen**: Peil- und Entfernungslineal (zeigt Seemeilen, Kurs, Fahrzeit & Marinequadrat).
- **Rechtsklick auf einen Kontakt oder eine BdU-Markierung**: Öffnet den **Koppel-Vektor (Abfangrechner)** – wähle eine Fahrtstufe (z. B. *Große Fahrt* oder *AK voraus*) und übernehme Treffpunkt + Maschinentelegraf mit einem Klick.

---

## 2. Boot, Vorräte & Stützpunkte

- **Diesel (Überwasser)**: Bei **Halbe Fahrt (10 kn)** liegt die Reichweite bei ca. **8 500 sm**. `AK voraus (17,7 kn)` verbraucht durch den kubischen Widerstand ein Vielfaches – nutze es gezielt für kurze Vorläufe, nicht für tagelange Atlantik-Märsche.
- **Batterie (Unterwasser)**: Bei **Schleichfahrt (2,5 kn)** hält die Batterie rund **43 Stunden**, bei `AK voraus (7,6 kn)` nur noch **ca. 1,9 Stunden**. Über Wasser lädt die Batterie mit `+8 %/h` (bei `AK voraus` nur `+2 %/h`).
- **Tiefenbereiche**:
  - `0–1,5 m`: Aufgetaucht (Diesel, Brücke, UZO, Deckgeschütz)
  - `9–14 m`: Sehrohrtiefe (Angriffssehrohr ausfahrbar, Torpedoschuss bis 15 m möglich)
  - `150 m`: Sichere Maximaltiefe bei 100 % Druckkörper
  - `160 m`: Nenn-Zerstörtiefe – **Achtung:** Bei beschädigtem Druckkörper sinkt die Zerstörtiefe drastisch (bei 50 % Rumpf bereits **~124 m**, bei 20 % nur noch **~102 m**!).
- **Feindfahrt beenden**: Fahre aufgetaucht bis auf **12 sm** an einen eigenen Stützpunkt (z. B. Lorient, Brest, Bergen) heran. Oben erscheint der Button **„Einlaufen“** – deine Versenkungen werden beim BdU verbucht, das Boot wird überholt, betankt und neu ausgerüstet.

---

## 3. Taktik: Wie man einen Konvoi angreift

Ein Frontalangriff von hinten gegen einen Geleitzug scheitert fast immer, weil du getaucht langsamer bist als der Konvoi. Der Schlüssel heißt **Vorlauf (End-Around) und Hinterhalt**:

### Schritt 1: Aufspüren & Fühlung halten
1. **BdU-Funksprüche (`F6`)** sofort entschlüsseln und auf der Karte markieren. Rechtsklick auf die rote Markierung → **Koppel-Vektor** öffnen und Abfangkurs mit *Große Fahrt (14 kn)* oder *AK voraus (17,7 kn)* setzen.
2. **Horch-Zwischenstopp**: Wenn du dich im Zielgebiet befindest (besonders nachts oder im Nebel), tauche kurz auf **30–40 m** und gehe auf **Schleichfahrt (2,5 kn)**. Im Horchraum (`F5`) hörst du Konvois bis **25 sm** weit – doppelt so weit wie bei Tagessicht (`14 sm`).
3. **Funkstille beachten**: Eine Standortmeldung an den BdU liefert zwar frische Geleitzugmeldungen, wird aber von Konvois innerhalb von **60 sm** angepeilt (**HF/DF**) und lockt bis zu zwei Bewacher an deinen Sendeort.

### Schritt 2: In Schussposition laufen (Vorlauf)
1. Halte dich **außerhalb der feindlichen Sichtweite** (am Tag ca. 8–9 sm, nachts ca. 1,5–2 sm) parallel zum Konvoi und überhole ihn aufgetaucht mit `Große Fahrt` oder `AK voraus`.
2. Setze dich **3–5 sm schräg voraus** vor den Konvoikurs (ca. 1–2 km seitlich neben die Fahrtrichtung, um optimale **Breitseiten mit ~90° Lagewinkel** zu erhalten).
3. Gehe frühzeitig auf **Sehrohrtiefe (12 m)**, drossele auf **Schleichfahrt (2,5 kn)** oder **Stopp** und **flute alle Bugrohre (`F4` → „Alle bewässern“)**, bevor die Eskorten herankommen.

### Schritt 3: Wahl von Tageszeit, Torpedo & Ziel
- **Nachtangriff (aufgetaucht mit UZO auf `F4`)**: Klassische U-Boot-Taktik! Nachts beträgt die Sichtweite nur ~2,5 sm (für den Feind gegen dein niedriges Boot nur ~1,5 sm). Du bist beweglicher, siehst Ziele durch die UZO und kannst nach dem Schuss mit Diesel ablaufen.
- **Tagangriff (getaucht mit Sehrohr auf `F3`/`F4`)**:
  - **Sehrohr tief halten** (Regler niedrig) und **langsam fahren (≤ 2,5 kn)** – schnelle Fahrt erzeugt eine verräterische Schaumfahne am Sehrohr!
  - **G7e-Elektrotorpedos (Rohre III, IV, V)** bevorzugen: Sie laufen mit 30 kn **völlig blasenfrei**. Die schnelleren **G7a-Dampftorpedos (Rohre I, II, 44 kn)** ziehen bei Tageslicht eine sichtbare Blasenbahn, die Bewacher direkt zu deinem Abschussort führt!
- **Zielauswahl & Tiefeneinstellung**:
  - Priorisiere **Tanker (6 000–11 000 BRT)** und große Frachter. Große Tanker brauchen meist **2 Torpedos**, kleinere Frachter (< 4 000 BRT) sinken oft nach **1 Treffer**.
  - Tiefeneinstellung: `4 m` trifft fast alle Handelsschiffe sicher. Willst du ein Geleitschiff (Korvette/Zerstörer, Tiefgang nur ~3,5 m) bekämpfen, stelle `2–3 m` ein – auf `6–7 m` läuft der Torpedo unter dem Kiel durch!
- **TVhRe bedienen (`F4`)**:
  1. Ziel im Sehrohr/UZO anvisieren.
  2. Mit **`Enter`** Peilung (+ Stadimeter-Entfernung) übernehmen oder mit **`A`** Zieldaten als Hilfe automatisch füllen.
  3. Prüfe die grüne **`Lösung`**-Lampe und den **Schusswinkel** (möglichst klein halten, sonst Boot leicht eindrehen).
  4. Auf **800–2 000 m** Entfernung feuern (`Leertaste`) – je kürzer die Laufzeit, desto geringer der Fehler bei Zickzack-Kursen des Konvois!
- **Nachzügler & Einzelfahrer**: Ein bereits gestoppter oder ungeleiteter Frachter lässt sich bei ruhiger See (`≤ 2,5 m`) sparsam mit dem **8,8-cm-Deckgeschütz (`F2` → `G`)** versenken – aber niemals in Nähe von Geleitschiffen, da Mündungsfeuer die Eskorten alarmiert!

---

## 4. Was tun, wenn Begleitschiffe dich erkannt haben?

Bewacher (Korvetten, Sloops, Zerstörer) wechseln bei Entdeckung in den Zustand `INVESTIGATE` (Suche) und bei ASDIC-Ortung in `ATTACK` (Angriff).

### Woran erkennen dich die Bewacher?
1. **Ausguck**: Aufgetaucht in Sichtweite oder ausgefahrenes Sehrohr (besonders bei schneller Fahrt und ruhiger See).
2. **Horchgerät der Bewacher**: Unter Wasser ab **> 4 kn** innerhalb von **1,5 sm**!
3. **Torpedolaufbahn & Treffer**: Blasenbahn eines G7a bei Tag oder ein Torpedotreffer im Konvoi ziehen bis zu 3 nahe Bewacher an den Abschussort.
4. **Funkpeilung (HF/DF)**: Eigener Funkspruch innerhalb von 60 sm.

### Sofortmaßnahmen bei Entdeckung („Wir sind gesichtet!“ / Beschuss)
1. **Sofort Alarmtauchen (`T`)**: Aufgetaucht gegen Zerstörer-Geschütze hast du keine Chance – bereits wenige Granattreffer reißen den Druckkörper auf. *(Hinweis: Ist die Geschützbedienung an Deck, dauert das Einsteigen 15 s vor dem Fluten – bei Konvoi-Nähe Geschütz unbesetzt lassen!)*
2. **Sofort tief gehen (`60–100 m`)**: Sobald du unter Wasser bist, brechen die Bewacher das Geschützfeuer ab und müssen dich erst wieder per ASDIC suchen.
3. **Kurs um 90° ändern & Fahrt rausnehmen**:
   - Drehe während des Abtauchens **quer zur Anlaufrichtung des Bewachers** ab, damit du nicht an der letzten bekannten Position bleibst.
   - Sobald du etwas Abstand gewonnen hast (ca. 30–60 s), gehe konsequent auf **Schleichfahrt (2,5 kn)**! Über 4 kn verraten dich deine eigenen Schrauben im Horchgerät des Bewachers.
4. **Geduld zahlt sich aus**: Ein Bewacher sucht maximal **50 Spielminuten** ohne neue Ortung und entfernt sich nie weiter als **22 sm** vom Geleitzug. Sobald er zum Konvoi zurückkehrt, kannst du sicher wieder auftauchen, Batterie laden und den Konvoi ggf. erneut überholen.

---

## 5. Verhalten bei ASDIC-Ortung & Wasserbomben

Hörst du im Horchraum (`F5`) regelmäßige **ASDIC-Pings** oder meldet das KTB *„ASDIC-Ortung! … läuft an“*, beginnt das Katz-und-Maus-Spiel unter Wasser.

### So funktioniert das feindliche ASDIC im Spiel
- **Reichweite**: `3,5 sm`, Suchkegel `±20°` (schwenkt vor dem Bug).
- **Aspekt-Vorteil (Boot ausrichten!)**: Zeigst du dem Zerstörer deine **Breitseite**, bist du ein riesiges Echo. Drehst du **Bug oder Heck direkt auf die Ping-Peilung** (auf `F5` am Peilschreiber ablesbar), schrumpft deine Echofläche fast auf die Hälfte!
- **Tiefe & Wetter helfen**: Unterhalb von **120 m** sinkt die ASDIC-Ortungschance um **25 %**, bei schwerem Seegang (`> 3 m`) um **40 %**.
- **Die ASDIC-Totzone**: Direkt vor dem Bug des anlaufenden Zerstörers (`< 180 m` bzw. `< 1,2 × eigene Tiefe`) verliert er den Kontakt! Genau in diesem Moment läuft er „blind“ auf deine **vorhergesagte Position & Tiefe** ein und wirft eine Salve aus **6–10 Wasserbomben** (Sinkrate `3 m/s`, Schaden bis `60 m`, tödlich `< 7 m`).

### Das Ausweichmanöver (Schritt für Schritt)
1. **Im Horchraum (`F5`) bleiben**: Dort siehst du sowohl die Peilung der ASDIC-Pings und Zerstörer-Schrauben als auch Tiefe, Fahrt, Druckkörper, Leck und Batterie in einer Übersicht.
2. **Vor dem Anlauf**: Gehe tief (**80–120 m**, aber **immer sicher oberhalb der Zerstörtiefe!**) und drehe Bug oder Heck auf die Peilung des Zerstörers, während du leise mit **Schleichfahrt (2,5 kn)** kriechst.
3. **Wenn der Zerstörer anläuft („Wasserbomben! … läuft über uns weg“)**:
   - Sobald die Schraubengeräusche extrem laut werden und der Zerstörer in die Totzone einläuft, **kurz `AK voraus` (7,6 kn) + hartes Ruder (90° weg vom Kurs des Zerstörers) + Tiefenwechsel um 30–40 m** (z. B. von 80 m auf 120 m oder von 110 m auf 70 m)!
   - Da die Wasserbomben `3 m/s` sinken (auf 100 m Tiefe brauchen sie über 30 Sekunden!), bringt dich dieser kurze Sprint aus dem 60-m-Schadensradius der Detonationen.
4. **Nach den Detonationen sofort wieder leise werden**:
   - Der Zerstörer läuft nach dem Abwurf erst ca. `1 100 m` ab, um neu zu wenden.
   - Nutze diese Pause, um **sofort wieder auf Schleichfahrt (2,5 kn)** zurückzugehen und deinen Kurs erneut zu ändern, damit sein nächster ASDIC-Suchschwenk ins Leere läuft!
5. **Bei Treffern, Rumpfschaden & Wassereinbruch**:
   - **Sofort Zerstörtiefe prüfen!** Jeder Treffer senkt die maximale Tauchtiefe (z. B. bei 50 % Rumpf nur noch ~124 m). Steige sofort über die neue sichere Tiefe, sonst zerdrückt der Wasserdruck das Boot!
   - **Boot sackt durch (Wassereinbruch)**: Bei starkem Leck reicht Schleichfahrt nicht mehr, um die Tiefenruder wirken zu lassen – gehe kurz auf **Halbe Fahrt (5 kn)**, um die Tiefe zu halten, bis die Leckwehr das Leck abgedichtet hat. Im äußersten Notfall hilft **Anblasen (`S`)**, das immer Auftrieb liefert.
   - **Munition der Bewacher ist endlich**: Jeder Bewacher trägt **40 Wasserbomben**. Hat er alle verbraucht, bricht er die Unterwasserjagd endgültig ab und kehrt zum Konvoi zurück.
