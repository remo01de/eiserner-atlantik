<script setup>
import { ref } from 'vue'

defineProps({
  modelValue: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const tab = ref('basics')
</script>

<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="manual-card">
      <div class="panel-title">
        <span>Kommandanten-Handbuch · Typ VII C</span>
        <q-btn flat dense round size="xs" icon="close" aria-label="Handbuch schließen" @click="emit('update:modelValue', false)" />
      </div>

      <div class="tabs" role="tablist" aria-label="Handbuch-Kapitel">
        <button type="button" role="tab" :aria-selected="tab === 'basics'" @click="tab = 'basics'">Stationen & Boot</button>
        <button type="button" role="tab" :aria-selected="tab === 'convoy'" @click="tab = 'convoy'">Konvoi-Angriff</button>
        <button type="button" role="tab" :aria-selected="tab === 'spotted'" @click="tab = 'spotted'">Entdeckt!</button>
        <button type="button" role="tab" :aria-selected="tab === 'depthcharges'" @click="tab = 'depthcharges'">Wasserbomben</button>
      </div>

      <div class="body">
        <section v-if="tab === 'basics'">
          <h3>Gefechtsstationen & Tasten</h3>
          <ul>
            <li><strong>F1 Kartentisch</strong>: Linksklick setzt Wegpunkt, Rechtsklick zieht Lineal oder öffnet auf Kontakten/BdU-Marken den <em>Koppel-Vektor</em>.</li>
            <li><strong>F2 Brücke / Geschütz</strong>: Ausguck, Fernglas (<code>B</code>), 8,8-cm-Deckgeschütz (<code>G</code>, nur aufgetaucht & Seegang ≤ 2,5 m).</li>
            <li><strong>F3 Sehrohr</strong>: Nur auf <strong>9–14 m</strong> Tiefe. Zoom <code>Z</code>, Stadimeter <code>R</code>, Peilung an TVhRe <code>Enter</code>, Auto-Daten <code>A</code>.</li>
            <li><strong>F4 TVhRe</strong>: Vorhaltrechner & Torpedorohre I–V. Rohre vor dem Schuss <strong>fluten</strong>! Feuer mit <code>Leertaste</code> (bis 15 m Tiefe).</li>
            <li><strong>F5 Horchraum (GHG)</strong>: Nur getaucht bei <strong>≤ 5 kn</strong>, Reichweite <strong>25 sm</strong>. Zeigt auch ASDIC-Pings und Bootszustand.</li>
            <li><strong>F6 Funk / KTB</strong>: BdU-Sprüche entschlüsseln & auf Karte markieren. <em>Vorsicht:</em> Standortmeldung wird in 60 sm angepeilt (HF/DF)!</li>
            <li><strong>T</strong> Alarmtauchen (40 m) · <strong>P</strong> Sehrohrtiefe (12 m) · <strong>S</strong> Auftauchen (0 m) · <strong>L</strong> Rotlicht.</li>
          </ul>
          <h3>Diesel, Batterie & Einlaufen</h3>
          <ul>
            <li><strong>Halbe Fahrt (10 kn)</strong> ist die wirtschaftlichste Marschfahrt (~8 500 sm). <strong>Schleichfahrt (2,5 kn)</strong> hält ~43 h Batterie, <strong>AK getaucht (7,6 kn)</strong> nur ~1,9 h.</li>
            <li>Aufgetaucht bis auf <strong>12 sm</strong> an einen Stützpunkt (Lorient, Brest, Bergen …) heranfahren → oben erscheint <strong>Einlaufen</strong>.</li>
          </ul>
        </section>

        <section v-else-if="tab === 'convoy'">
          <h3>1. Aufspüren & Vorlauf (End-Around)</h3>
          <ul>
            <li>BdU-Meldung entschlüsseln, auf Karte anzeigen und per Rechtsklick den <strong>Koppel-Vektor</strong> mit <em>Große Fahrt (14 kn)</em> oder <em>AK (17,7 kn)</em> anlegen.</li>
            <li>Im Zielgebiet kurz auf <strong>30–40 m</strong> tauchen und mit <strong>Schleichfahrt (2,5 kn)</strong> im Horchraum (<code>F5</code>) lauschen (25 sm Reichweite!).</li>
            <li>Konvois nicht von achtern verfolgen: Aufgetaucht außerhalb der Sichtweite überholen und <strong>3–5 sm schräg voraus</strong> vor dem Konvoikurs in Stellung gehen.</li>
          </ul>
          <h3>2. Schussposition, Torpedowahl & TVhRe</h3>
          <ul>
            <li><strong>Nachts aufgetaucht (UZO)</strong>: Geringe Sichtweite (~1,5 sm gegen dich), hohe Beweglichkeit und schneller Rückzug mit Diesel.</li>
            <li><strong>Tagsüber getaucht (Sehrohr)</strong>: Langsam fahren (≤ 2,5 kn) und Sehrohr tief halten – sonst verrät dich die Schaumfahne. Bevorzuge blasenfreie <strong>G7e-Elektrotorpedos</strong> (Rohre III–V), da <strong>G7a-Dampftorpedos</strong> (Rohre I–II) bei Tag eine verräterische Blasenbahn ziehen!</li>
            <li><strong>Ziele & Tiefe</strong>: Tanker (6 000–11 000 BRT) brauchen oft 2 Treffer, kleine Frachter 1 Treffer. <code>4 m</code> Tiefe trifft Handelsschiffe sicher; für Korvetten/Zerstörer <code>2–3 m</code> wählen.</li>
            <li>Auf <strong>800–2 000 m</strong> bei möglichst kleinem Schusswinkel feuern, Rohre rechtzeitig vorher fluten!</li>
          </ul>
        </section>

        <section v-else-if="tab === 'spotted'">
          <h3>Wodurch Bewacher dich entdecken</h3>
          <ul>
            <li><strong>Ausguck</strong> (aufgetaucht oder ausgefahrenes Sehrohr bei Fahrt), <strong>eigenes Horchgerät</strong> (ab &gt; 4 kn getaucht in 1,5 sm), <strong>G7a-Blasenbahn</strong> bei Tag, <strong>Torpedotreffer / Mündungsfeuer</strong> und <strong>Funkpeilung (HF/DF)</strong>.</li>
          </ul>
          <h3>Sofortmaßnahmen bei Entdeckung</h3>
          <ol>
            <li><strong>Sofort Alarmtauchen (<code>T</code>)</strong>: Über Wasser zerschießen Zerstörer-Geschütze das Boot rasch. <em>(Geschützbedienung an Deck verzögert das Tauchen um 15 s!)</em></li>
            <li><strong>Tiefe gewinnen (60–100 m)</strong> und gleichzeitig <strong>Kurs um 90° ändern</strong>, um vom letzten bekannten Punkt wegzukommen.</li>
            <li><strong>Auf Schleichfahrt (2,5 kn) drosseln</strong>: Über 4 kn orten die Bewacher deine Schrauben im Horchgerät!</li>
            <li><strong>Durchhalten</strong>: Bewacher brechen nach <strong>50 Minuten</strong> ohne neue Ortung, ab <strong>22 sm</strong> Abstand zum Konvoi oder bei 0 Wasserbomben ab und kehren in die Formation zurück.</li>
          </ol>
        </section>

        <section v-else>
          <h3>ASDIC-Physik ausnutzen</h3>
          <ul>
            <li><strong>ASDIC-Kegel</strong>: Reichweite 3,5 sm, ±20° Suchkegel. <strong>Bug oder Heck auf die Ping-Peilung drehen</strong> (<code>F5</code>) halbiert deine Echofläche gegenüber einer Breitseite!</li>
            <li><strong>Tiefe & Seegang</strong>: Unter <strong>120 m</strong> sinkt die Ortungschance um 25 %, bei Seegang &gt; 3 m um 40 %.</li>
            <li><strong>ASDIC-Totzone</strong>: Direkt vor dem anlaufenden Zerstörer (&lt; 180 m bzw. &lt; 1,2× Tiefe) verliert er den Kontakt und wirft blind auf deine vorhergesagte Position &amp; Tiefe.</li>
          </ul>
          <h3>Ausweichmanöver beim Wasserbomben-Anlauf</h3>
          <ol>
            <li><strong>Im Horchraum (<code>F5</code>) bleiben</strong>: Peilung der Zerstörer-Schrauben, Pings und deinen Druckkörper ständig im Blick behalten.</li>
            <li><strong>Beim Anlauf („läuft über uns weg“)</strong>: Sobald der Zerstörer in die Totzone kommt, kurz <strong>AK voraus (7,6 kn) + 90° abdrehen + Tiefe um 30–40 m wechseln</strong>. Wasserbomben sinken mit <code>3 m/s</code> (Schadensradius 60 m, tödlich &lt; 7 m).</li>
            <li><strong>Danach sofort wieder Schleichfahrt (2,5 kn)</strong> und Kurs wechseln, während der Bewacher ~1 100 m zum Wenden abläuft.</li>
            <li><strong>Bei Schäden &amp; Lecks</strong>: Zerstörtiefe sinkt mit dem Rumpfzustand (bei 50 % Rumpf bereits ~124 m) – sofort höher gehen! Sackt das Boot durch, kurz <strong>Halbe Fahrt (5 kn)</strong> für Tiefenruder-Auftrieb oder im Notfall <strong>Anblasen (<code>S</code>)</strong>. Jeder Bewacher hat maximal <strong>40 Wasserbomben</strong>.</li>
          </ol>
        </section>
      </div>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.manual-card {
  width: min(680px, 94vw);
  max-height: 84vh;
  display: flex;
  flex-direction: column;
}
.tabs {
  display: flex;
  border-bottom: 1px solid var(--line);
  background: var(--bg-deep);
}
.tabs button {
  flex: 1;
  min-block-size: 34px;
  padding: 6px 10px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  background: transparent;
  color: var(--muted);
  border: none;
  border-right: 1px solid var(--line);
  cursor: pointer;
}
.tabs button:last-child { border-right: none; }
@media (hover: hover) {
  .tabs button:hover { color: var(--text); background: var(--panel-2); }
}
.tabs button:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: -2px; }
.tabs button[aria-selected="true"] {
  color: var(--brass-bright);
  background: var(--panel);
  box-shadow: inset 0 -2px 0 var(--brass-bright);
}
.body {
  padding: 14px 18px 18px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text);
}
h3 {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--brass-bright);
  margin: 0 0 8px;
}
h3:not(:first-child) { margin-top: 16px; }
ul, ol { margin: 0 0 8px; padding-left: 18px; }
li { margin-bottom: 5px; }
strong { color: #f0e8d4; }
code {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 0 4px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  border-radius: 2px;
  color: var(--brass-bright);
}
</style>
