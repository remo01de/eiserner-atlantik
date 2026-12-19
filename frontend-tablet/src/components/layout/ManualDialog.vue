<script setup>
import { ref } from 'vue'
import { HAPTIC } from '../../utils/haptics.js'

defineProps({
  modelValue: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const tab = ref('touch')

function pickTab(t) {
  tab.value = t
  HAPTIC.tap()
}
</script>

<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="manual-card">
      <div class="panel-title">
        <span>Tablet-Handbuch · Typ VII C (Version 2)</span>
        <button type="button" class="close-btn touch-btn" aria-label="Handbuch schließen" @click="emit('update:modelValue', false); HAPTIC.tap()">
          <q-icon name="close" size="20px" />
        </button>
      </div>

      <div class="tabs" role="tablist" aria-label="Handbuch-Kapitel">
        <button type="button" role="tab" class="touch-btn" :aria-selected="tab === 'touch'" @click="pickTab('touch')">Touch & Gesten</button>
        <button type="button" role="tab" class="touch-btn" :aria-selected="tab === 'convoy'" @click="pickTab('convoy')">Konvoi-Angriff</button>
        <button type="button" role="tab" class="touch-btn" :aria-selected="tab === 'spotted'" @click="pickTab('spotted')">Entdeckt!</button>
        <button type="button" role="tab" class="touch-btn" :aria-selected="tab === 'depthcharges'" @click="pickTab('depthcharges')">Wasserbomben</button>
      </div>

      <div class="body">
        <section v-if="tab === 'touch'">
          <h3>Steuerung nur mit Fingern</h3>
          <ul>
            <li><strong>Fahrstand-Schublade (unten mittig)</strong>: Tippen Sie auf jeder Station auf <em>Fahrstand</em>, um Kreiselkompass, Tiefenmesser, Telegraf und Vorräte herauszuziehen. Nach links wischen oder daneben tippen schließt sie wieder.</li>
            <li><strong>Seekarte</strong>: 1 Finger verschiebt die Karte, 2 Finger zoomen (Pinch). Wählen Sie oben links das Werkzeug: <em>Karte</em>, <em>Wegpunkt</em>, <em>Lineal</em> oder <em>Abfangen</em>.</li>
            <li><strong>Brücke &amp; 8,8-cm-Geschütz</strong>: Mit dem Finger im Bild schwenken, 2 Finger schalten das Fernglas ein/aus. Unten mittig liegt die Daumen-Feinsteuerung (gedrückt halten für schnelles Drehen).</li>
            <li><strong>Angriffssehrohr &amp; TVhRe</strong>: Vergrößerung per Button oder 2-Finger-Zoom (1,5x / 6x). Im TVhRe lassen sich alle Drehregler rund drehen oder mit +/− gedrückt halten fein verstellen.</li>
            <li><strong>Horchraum (GHG)</strong>: Drehen Sie das Horchrad mit dem Finger oder fahren Sie direkt über den Peilschreiber, um Schraubengeräusche anzupeilen (getaucht bei ≤ 5 kn).</li>
            <li><strong>Sofortbefehle unten rechts</strong>: <em>Alarm</em> (40 m), <em>Sehrohr</em> (12 m), <em>Auf</em> (0 m) und der rote <em>Los! / Feuer!</em>-Schalter sind immer direkt erreichbar.</li>
          </ul>
          <h3>Tipp für iPad &amp; Android-Tablets</h3>
          <ul>
            <li>Tippen Sie im Browser-Menü auf <strong>„Zum Home-Bildschirm“</strong> (PWA) oder nutzen Sie das <strong>Vollbild-Symbol</strong> oben rechts – so verschwindet die Browserleiste komplett.</li>
          </ul>
        </section>

        <section v-else-if="tab === 'convoy'">
          <h3>1. Aufspüren &amp; Vorlauf</h3>
          <ul>
            <li>Im <strong>Funkraum</strong> BdU-Meldungen entschlüsseln und direkt auf der Karte anzeigen lassen. Mit dem Werkzeug <em>Abfangen</em> (oder im rechten Kontakt-Panel) den <strong>Koppel-Vektor</strong> mit <em>Große Fahrt</em> oder <em>AK</em> anlegen.</li>
            <li>Im Zielgebiet auf <strong>30–40 m</strong> tauchen und mit <strong>Schleichfahrt (2,5 kn)</strong> im Horchraum lauschen (bis 25 sm Reichweite).</li>
            <li>Konvois aufgetaucht außerhalb der Sichtweite überholen und 3–5 sm schräg voraus in Stellung gehen.</li>
          </ul>
          <h3>2. Schussposition &amp; TVhRe</h3>
          <ul>
            <li><strong>Nachts aufgetaucht (UZO)</strong>: Sehr geringe eigene Sichtbarkeit, hohe Geschwindigkeit mit Diesel.</li>
            <li><strong>Tagsüber getaucht (Sehrohr)</strong>: Auf 12 m bleiben, langsam fahren (≤ 2,5 kn), blasenfreie <strong>G7e-Torpedos</strong> (Rohre III–V) bevorzugen.</li>
            <li>Ziel ins Fadenkreuz nehmen, <em>Peilung → TVhRe</em> tippen (oder <em>Zieldaten übernehmen</em>), Rohre rechtzeitig <strong>fluten</strong>, Tiefe unter dem Tiefgang wählen (Frachter 4 m, Bewacher 2–3 m) und auf 800–2 000 m abfeuern.</li>
          </ul>
        </section>

        <section v-else-if="tab === 'spotted'">
          <h3>Was tun, wenn Sie entdeckt werden?</h3>
          <ul>
            <li><strong>Sofort „Alarm“ tippen!</strong> Das Boot geht mit 1,25 m/s auf 40 m.</li>
            <li><strong>Kurs hart ändern (90° weg)</strong> im Fahrstand-Kompass, damit das Geleitboot den Tauchpunkt verfehlt.</li>
            <li><strong>Auf 80–120 m tauchen</strong> und Fahrt auf <strong>Schleichfahrt (2,5 kn)</strong> reduzieren, damit die eigenen Schrauben leise werden.</li>
            <li>Über <strong>ASDIC-Pings</strong> im Horchraum verfolgen, aus welcher Richtung der Zerstörer anläuft.</li>
          </ul>
        </section>

        <section v-else>
          <h3>Wasserbomben-Angriff überstehen</h3>
          <ul>
            <li>ASDIC verliert das Boot ab etwa 180 m Nähe – der Zerstörer wirft dann auf den vorausberechneten Punkt.</li>
            <li>Kurz vor dem Abwurf <strong>Kurs um 90° wechseln</strong> und kurz <strong>Halbe / AK Fahrt</strong> geben, danach sofort wieder auf <strong>Schleichfahrt</strong> gehen.</li>
            <li><strong>Tiefenvariation</strong>: Zwischen 90 m und 140 m wechseln (Druckkörper-Zerstörtiefe im Auge behalten!).</li>
            <li>Bei <strong>Wassereinbruch</strong>: Fahrt halten (Tiefenruder wirken nur mit Fahrt!), im Notfall <em>Auf</em> tippen, um die Tanks anzublasen.</li>
          </ul>
        </section>
      </div>

      <div class="foot">
        <button type="button" class="ok-btn touch-btn" @click="emit('update:modelValue', false); HAPTIC.tap()">Verstanden</button>
      </div>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.manual-card {
  width: min(740px, 94vw);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
}
.close-btn {
  min-inline-size: 40px;
  min-block-size: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.tabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 10px 12px;
  background: var(--bg-deep);
  border-bottom: 1px solid var(--line);
}
.tabs button {
  min-block-size: 46px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: var(--panel);
  color: var(--muted);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.tabs button[aria-selected="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
  color: #141008;
}
.body {
  padding: 14px 18px;
  overflow-y: auto;
  overscroll-behavior: contain;
  font-size: 13.5px;
  line-height: 1.65;
}
h3 {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 18px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--brass-bright);
  margin: 4px 0 8px;
}
ul { margin: 0 0 14px; padding-left: 20px; }
li { margin-bottom: 8px; }
.foot {
  padding: 10px 14px;
  border-top: 1px solid var(--line);
  display: flex;
  justify-content: flex-end;
}
.ok-btn {
  min-block-size: 46px;
  padding: 0 22px;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
  border: 1px solid var(--brass-bright);
  border-radius: 5px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  cursor: pointer;
}
@media (max-width: 600px) {
  .tabs { grid-template-columns: repeat(2, 1fr); }
}
</style>
