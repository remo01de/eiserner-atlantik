// Interaktive Ausbildung: erste begleitete Feindfahrt (8 aufeinander aufbauende Schritte).
import { bearingDeg, movePosition, normalize360 } from '../utils/geo.js'
import { nearestSeaPoint } from '../data/coastline.js'
import { gridLabel } from '../utils/marineGrid.js'
import { cipherGroups, ftNumber } from './Radio.js'
import { activeOptic } from './optics.js'
import { updateTdc } from './TorpedoSystem.js'

export const TUTORIAL_STEPS = [
  {
    id: 'radio',
    title: 'Funkspruch auswerten',
    station: 'radio',
    stationLabel: 'Funkraum (F6)',
    instruction: 'Öffnen Sie den Funkraum und lesen Sie die Lagemeldung des BdU zur Zielposition im Übungsquadrat.',
    hint: 'Tipp: Mit „Auf Karte zeigen“ zentriert die Seekarte direkt auf die gemeldete Position.',
    check: (s) => s.ui.station === 'radio' || s.ui.unreadRadio === 0,
  },
  {
    id: 'course',
    title: 'Kurs auf der Seekarte setzen',
    station: 'map',
    stationLabel: 'Seekarte (F1)',
    instruction: 'Wechseln Sie zur Seekarte und setzen Sie einen Wegpunkt in Richtung des gemeldeten Handelsschiffs.',
    hint: 'Desktop: Linksklick auf die Karte (Rechtsklick öffnet Lineal / Abfangkurs) · Tablet: Modus „Wegpunkt“ und tippen.',
    check: (s) => s.uboat.waypoints.length > 0,
  },
  {
    id: 'listening',
    title: 'Auf Horchfahrt gehen',
    station: 'hydrophone',
    stationLabel: 'Horchraum (F5)',
    instruction: 'Öffnen Sie den Horchraum und klicken Sie auf „Horchfahrt“, damit das Boot abtaucht und das Ziel akustisch ortet.',
    hint: 'Auf 30 m Tiefe bei 2,5 kn arbeiten die Gruppenhorchgeräte (GHG) besonders störungsfrei.',
    check: (s) => s.uboat.targetDepthMeters >= 10 || s.uboat.depthMeters >= 10,
  },
  {
    id: 'bearing',
    title: 'Kontakt einpeilen & übertragen',
    station: 'hydrophone',
    stationLabel: 'Horchraum (F5)',
    instruction: 'Klicken Sie in der Kontaktliste auf den georteten Frachter (H01) und drücken Sie „Peilung → Karte“ oder „Peilung → TVhRe“.',
    hint: 'Die Horchpeilung wird als gestrichelte Linie auf der Seekarte eingetragen.',
    check: (s) => s.hydrophoneBearings.length > 0 || s.uboat.tdc.hasData,
  },
  {
    id: 'visual',
    title: 'Sichtkontakt herstellen',
    station: 'periscope',
    stationLabel: 'Sehrohr (F3) / Brücke (F2)',
    instruction: 'Gehen Sie auf Sehrohrtiefe (12 m, Taste P) oder tauchen Sie auf und bringen Sie das Ziel ins Fadenkreuz.',
    hint: 'Nutzen Sie ggf. den Zeitraffer (10x / 60x), bis der Frachter in Sichtweite läuft.',
    check: (s) =>
      activeOptic(s) !== null &&
      (s.contacts.some(
        (c) =>
          !c.lost &&
          c.source === 'visual' &&
          (c.visualMs == null || s.campaign.worldTimeMs - c.visualMs <= 20 * 1000),
      ) ||
        s.uboat.tdc.sources?.bearing === 'optic' ||
        s.uboat.tdc.sources?.bearing === 'auto'),
  },
  {
    id: 'tdc_data',
    title: 'Zieldaten an TVhRe übergeben',
    station: 'periscope',
    stationLabel: 'Sehrohr (F3) / Brücke (F2)',
    instruction: 'Richten Sie das Fadenkreuz auf das Ziel und drücken Sie „Zieldaten automatisch (A)“ oder „Peilung → TVhRe (Enter)“.',
    hint: 'Im TVhRe sehen Sie anschließend zu jedem Messwert die Datenquelle und Qualität.',
    check: (s) =>
      s.uboat.tdc.hasData &&
      (s.uboat.tdc.sources?.bearing === 'optic' || s.uboat.tdc.sources?.bearing === 'auto'),
  },
  {
    id: 'solution',
    title: 'Schusslösung im TVhRe prüfen',
    station: 'tdc',
    stationLabel: 'TVhRe (F4)',
    instruction: 'Öffnen Sie den Torpedovorhaltrechner und prüfen Sie, dass die Anzeige „Lösung klar“ (grün) meldet.',
    hint: 'Ist das Ziel noch außer Reichweite, laufen Sie näher heran und aktualisieren Sie die Zieldaten.',
    check: (s) => s.ui.station === 'tdc' && !!s.uboat.tdc.solution?.valid,
  },
  {
    id: 'fire',
    title: 'Torpedo los!',
    station: 'tdc',
    stationLabel: 'TVhRe (F4)',
    instruction: 'Wählen Sie ggf. einen Fächerschuss und drücken Sie „Torpedo los!“ (oder Leertaste), um Ihren ersten Angriff zu fahren.',
    hint: 'Beobachten Sie die Blasenbahn und den Treffer anschließend durch das Sehrohr!',
    check: (s) =>
      s.entities.some((e) => e.kind === 'torpedo') ||
      s.sunkLog.length > 0 ||
      s.uboat.tubes.some((t) => t.status === 'empty' || t.status === 'reloading'),
  },
]

export function freshTutorialState() {
  return {
    active: false,
    minimized: false,
    stepIndex: 0,
    completed: [],
    finished: false,
  }
}

/**
 * Richtet eine begleitete Ausbildungsfahrt ein: ruhiges Tageslicht, klares Übungsziel in ~3,8 sm
 * Abstand auf kreuzendem Kurs, ohne Geleitboote, mit passendem BdU-Übungsfunkspruch.
 */
export function createTutorialScenario(store) {
  const now = Date.parse('1941-09-12T09:30:00Z')
  store.campaign.worldTimeMs = now
  store.campaign.startTimeMs = now
  store.campaign.timeScale = 1

  // Ruhiges, klares Wetter für die erste Einweisung
  store.weather.windDirection = 250
  store.weather.windSpeedKnots = 10
  store.weather.fogDensity = 0.08
  store.weather.waveHeightMeters = 1.3
  store.weather.cloudCover = 0.28
  store.weather.rainIntensity = 0
  store.weather.frontPhase = 'clear'
  store.weather.frontLabel = 'Aufgelockert'

  // U-Boot auf offenem Atlantik mit klarem Kurs nach Westen
  store.uboat.lat = 51.2
  store.uboat.lon = -14.5
  store.uboat.heading = 285
  store.uboat.targetHeading = 285
  store.uboat.speedKnots = 10
  store.uboat.targetSpeedKnots = 10
  store.uboat.telegraph = 'halb'
  store.uboat.depthMeters = 0
  store.uboat.targetDepthMeters = 0

  // Direktor bereits initialisiert markieren, damit kein sofortiger Zufalls-Konvoi stört
  store.director.initialized = true
  store.director.nextConvoyMs = now + 24 * 3600 * 1000
  store.director.nextIndependentMs = now + 8 * 3600 * 1000
  store.director.nextWeatherMs = now + 2 * 3600 * 1000

  // Übungsziel: alleinfahrender Frachter ca. 3,8 sm voraus-backbord auf kreuzendem Kurs
  const rawPos = movePosition(store.uboat.lat, store.uboat.lon, 265, 3.8)
  const targetPos = nearestSeaPoint(rawPos.lat, rawPos.lon)
  const wp1 = nearestSeaPoint(...Object.values(movePosition(targetPos.lat, targetPos.lon, 20, 40)))
  const wp2 = nearestSeaPoint(...Object.values(movePosition(wp1.lat, wp1.lon, 25, 120)))
  const course = bearingDeg(targetPos.lat, targetPos.lon, wp1.lat, wp1.lon)

  const practiceShip = {
    id: store.nextId('s'),
    name: 'SS Aldebaran',
    type: 'Stückgutfrachter',
    brt: 5240,
    mastHeight: 28,
    sunk: false,
    state: 'formation',
    damage: 0,
    offsetX: 0,
    offsetY: 0,
  }
  const entity = {
    id: store.nextId('i'),
    kind: 'independent',
    name: practiceShip.name,
    waypoints: [
      [targetPos.lat, targetPos.lon],
      [wp1.lat, wp1.lon],
      [wp2.lat, wp2.lon],
    ],
    wpIndex: 1,
    lat: targetPos.lat,
    lon: targetPos.lon,
    baseCourse: course,
    course,
    speed: 8.5,
    zigzagOffset: 0,
    nextZigzagMs: now + 6 * 3600 * 1000,
    nextReportMs: Number.MAX_SAFE_INTEGER,
    ships: [practiceShip],
    escorts: [],
    spawnedMs: now,
  }
  store.entities = [entity]
  store.contacts = []
  store.radioLog = []
  store.ui.unreadRadio = 0

  const approxBrg = normalize360(Math.round(bearingDeg(store.uboat.lat, store.uboat.lon, targetPos.lat, targetPos.lon)))
  const grid = gridLabel(targetPos.lat, targetPos.lon)
  const plainText = [
    `Ausbildungsfahrt eröffnet. Übungsziel in Quadrat ${grid}.`,
    `Einzelfahrer SS Aldebaran (Stückgutfrachter, ca. 5.200 BRT, ungesichert) steht ca. 4 sm in Peilung ${String(approxBrg).padStart(3, '0')}°.`,
    `Generalkurs ${String(Math.round(course)).padStart(3, '0')}°, Fahrt 8,5 kn.`,
    'Ablauf: Kurs auf Karte absetzen → Horchfahrt → Ziel anpeilen → Sichtkontakt → TVhRe → Torpedo los!',
    'BdU · Ausbildungsleitung.',
  ].join('\n')
  store.receiveRadio({
    kind: 'bdu',
    priority: 'high',
    header: `${ftNumber(now)} · BdU → ${store.campaign.boatName}`,
    from: 'BdU · Ausbildungsleitung',
    to: store.campaign.boatName,
    plainText,
    cipherText: cipherGroups(plainText),
    decrypted: true,
    markerVisible: true,
    marker: {
      entityId: entity.id,
      label: 'Übungsziel SS Aldebaran',
      lat: targetPos.lat,
      lon: targetPos.lon,
      course,
      speed: 8.5,
      timeMs: now,
      errorNm: 1.5,
      grid,
    },
  })

  store.tutorial = {
    active: true,
    minimized: false,
    stepIndex: 0,
    completed: [],
    finished: false,
  }
  store.ui.station = 'map'
  updateTdc(store)
  store.addLog('Ausbildungsfahrt gestartet: Folgen Sie dem Leitfaden unten links.', 'radio')
}

/**
 * Prüft den aktuellen Ausbildungsschritt anhand des Spielzustands und rückt automatisch weiter.
 * @returns {boolean} true, wenn ein Schritt abgeschlossen wurde
 */
export function syncTutorialProgress(store) {
  const tut = store.tutorial
  if (!tut?.active || tut.finished) return false
  let advanced = false
  // Prüfe aktuellen Schritt (und ggf. unmittelbar folgende, falls bereits erfüllt)
  while (tut.stepIndex < TUTORIAL_STEPS.length) {
    const step = TUTORIAL_STEPS[tut.stepIndex]
    if (!step.check(store)) break
    if (!tut.completed.includes(step.id)) tut.completed.push(step.id)
    tut.stepIndex++
    advanced = true
  }
  if (tut.stepIndex >= TUTORIAL_STEPS.length && !tut.finished) {
    tut.finished = true
    store.addLog('Ausbildungsfahrt erfolgreich abgeschlossen! Gute Jagd, Herr Kaleun.', 'contact')
  }
  return advanced
}
