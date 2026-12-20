// Kenndaten der U-Boot-Typen (VII B, VII C, IX B), Realismusgrade und Verbrauchsmodell.

export const BOAT_TYPES = {
  VIIB: {
    id: 'VIIB',
    label: 'Typ VII B',
    era: '1939–1940 · Nordsee & Atlantik',
    summary: 'Wendig und schnell unter Wasser, etwas geringere Bunkerkapazität.',
    surfaceSpeedScale: 1.01,
    submergedSpeedScale: 1.05,
    turnScale: 1.15,
    diveScale: 1.08,
    dieselBurnScale: 1.12,
    crushDepth: 200,
    bowTubes: 4,
    sternTubes: 1,
    reserveTorpedoes: 9, // 14 gesamt
    defaultNames: ['U-47', 'U-48', 'U-99', 'U-100'],
  },
  VIIC: {
    id: 'VIIC',
    label: 'Typ VII C',
    era: '1941 · Arbeitspferd der Atlantikschlacht',
    summary: 'Ausgewogenes Atlantikboot mit solidem Druckkörper und 14 Torpedos.',
    surfaceSpeedScale: 1.0,
    submergedSpeedScale: 1.0,
    turnScale: 1.0,
    diveScale: 1.0,
    dieselBurnScale: 1.0,
    crushDepth: 220,
    bowTubes: 4,
    sternTubes: 1,
    reserveTorpedoes: 9, // 14 gesamt
    defaultNames: ['U-604', 'U-96', 'U-552', 'U-201'],
  },
  IXB: {
    id: 'IXB',
    label: 'Typ IX B',
    era: '1940–1942 · Fern-U-Boot',
    summary: '22 Torpedos (2 Heckrohre) und +45 % Reichweite, aber träger beim Tauchen.',
    surfaceSpeedScale: 1.03,
    submergedSpeedScale: 0.96,
    turnScale: 0.85,
    diveScale: 0.84,
    dieselBurnScale: 0.68,
    crushDepth: 230,
    bowTubes: 4,
    sternTubes: 2,
    reserveTorpedoes: 16, // 22 gesamt
    defaultNames: ['U-123', 'U-124', 'U-107', 'U-103'],
  },
}

export function getBoatSpec(typeId = 'VIIC') {
  return BOAT_TYPES[typeId] ?? BOAT_TYPES.VIIC
}

export function freshTubesForBoat(typeId = 'VIIC') {
  const spec = getBoatSpec(typeId)
  const tubes = []
  let id = 1
  for (let i = 0; i < spec.bowTubes; i++) {
    tubes.push({
      id: id++,
      location: 'bow',
      loaded: true,
      type: i < 2 ? 'G7a' : 'G7e',
      depth: 4,
      status: 'loaded',
      readyAtMs: null,
      reloadAtMs: null,
    })
  }
  for (let i = 0; i < spec.sternTubes; i++) {
    tubes.push({
      id: id++,
      location: 'stern',
      loaded: true,
      type: 'G7e',
      depth: 4,
      status: 'loaded',
      readyAtMs: null,
      reloadAtMs: null,
    })
  }
  return tubes
}

export const REALISM_PRESETS = {
  einsteiger: {
    id: 'einsteiger',
    label: 'Einsteiger',
    desc: 'Zieldaten-Automatik, taktische Konvoi-Übersicht auf der Karte, weniger Versager und mildere Schäden.',
    tdcAutoFill: true,
    mapLiveConvoys: true,
    dudScale: 0.45,
    damageScale: 0.65,
    fatigueScale: 0.55,
    detectionScale: 0.78,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    desc: 'Ausgewogene Simulation: Zieldaten-Hilfe verfügbar, realistische Ortung, Schäden und Rudeltaktik.',
    tdcAutoFill: true,
    mapLiveConvoys: false,
    dudScale: 1.0,
    damageScale: 1.0,
    fatigueScale: 1.0,
    detectionScale: 1.0,
  },
  realistisch: {
    id: 'realistisch',
    label: 'Realistisch',
    desc: 'Volle manuelle Feuerleitung (keine Zieldaten-Automatik), wachsame Eskorten, volle Ermüdung und Ausfälle.',
    tdcAutoFill: false,
    mapLiveConvoys: false,
    dudScale: 1.25,
    damageScale: 1.25,
    fatigueScale: 1.25,
    detectionScale: 1.2,
  },
}

export function getRealism(id = 'standard') {
  return REALISM_PRESETS[id] ?? REALISM_PRESETS.standard
}

/** Maschinentelegraf – Überwasser (Diesel). */
export const SURFACE_ORDERS = [
  { key: 'ak', label: 'AK voraus', knots: 17.7 },
  { key: 'gross', label: 'Große Fahrt', knots: 14 },
  { key: 'halb', label: 'Halbe Fahrt', knots: 10 },
  { key: 'langsam', label: 'Langsame Fahrt', knots: 6 },
  { key: 'stop', label: 'Stopp', knots: 0 },
  { key: 'zurueck', label: 'Zurück', knots: -5 },
]

/** Maschinentelegraf – Unterwasser (E-Maschine). */
export const SUBMERGED_ORDERS = [
  { key: 'ak', label: 'AK voraus', knots: 7.6 },
  { key: 'halb', label: 'Halbe Fahrt', knots: 5 },
  { key: 'schleich', label: 'Schleichfahrt', knots: 2.5 },
  { key: 'stop', label: 'Stopp', knots: 0 },
  { key: 'zurueck', label: 'Zurück', knots: -2 },
]

/** Befehl beim Wechsel zwischen Diesel und E-Maschine übersetzen. */
const TO_SUBMERGED = { ak: 'ak', gross: 'ak', halb: 'halb', langsam: 'schleich', stop: 'stop', zurueck: 'zurueck', schleich: 'schleich' }
const TO_SURFACE = { ak: 'ak', gross: 'gross', halb: 'halb', schleich: 'langsam', langsam: 'langsam', stop: 'stop', zurueck: 'zurueck' }

export function ordersFor(submerged, boatType = 'VIIC') {
  const base = submerged ? SUBMERGED_ORDERS : SURFACE_ORDERS
  const spec = getBoatSpec(boatType)
  const scale = submerged ? spec.submergedSpeedScale : spec.surfaceSpeedScale
  if (scale === 1) return base
  return base.map((o) => ({
    ...o,
    knots: o.knots > 0 ? Math.round(o.knots * scale * 10) / 10 : o.knots,
  }))
}

export function translateOrder(key, submerged) {
  return (submerged ? TO_SUBMERGED : TO_SURFACE)[key] ?? 'stop'
}

export function orderKnots(key, submerged, boatType = 'VIIC') {
  return ordersFor(submerged, boatType).find((o) => o.key === key)?.knots ?? 0
}

/** Tiefen-Konstanten (m). */
export const DEPTH = {
  surfaceMax: 1.5,      // bis hier gilt das Boot als aufgetaucht (Diesel)
  periscope: 12,
  periscopeMin: 9,
  periscopeMax: 14,
  alarm: 40,
  safe: 150,
  crush: 160,           // ab hier Druckschaden
  max: 230,
}

export const DIVE_RATE = { normal: 0.6, alarm: 1.25, surface: 0.5 } // m/s

/** Ein angeschlagener Druckkörper hält weniger aus: bei 0 % noch 55 % der Nenn-Zerstörtiefe. */
export function crushDepth(hullIntegrity, boatType = 'VIIC') {
  const nominal = getBoatSpec(boatType).crushDepth * (160 / 220)
  return nominal * (0.55 + 0.45 * Math.max(0, hullIntegrity) / 100)
}

/** Wassereinbruch (t/h) → Absinkgeschwindigkeit (m/s), wenn das Boot nicht angeblasen wird. */
export const FLOOD_SINK_PER_T = 0.004

/**
 * Verbrauch je Spielstunde (Prozent).
 *  Diesel:   d(v) = 0,02 + 9,76·10⁻⁵ · |v|³            (Reichweite ≈ 8 500 sm bei 10 kn)
 *  Laden:    +0,04 %/h Diesel, Batterie +8 %/h (bei AK nur +2 %/h)
 *  Batterie: b(v) = 0,4 + 0,12 · |v|³                  (≈ 43 h bei 2,5 kn, ≈ 1,9 h bei 7,6 kn)
 */
export const CONSUMPTION = {
  dieselBase: 0.02,
  dieselCubic: 0.0000976,
  dieselChargeExtra: 0.04,
  chargeRate: 8,
  chargeRateAtFlank: 2,
  batteryHotel: 0.4,
  batteryCubic: 0.12,
}

export function dieselPerHour(speedKnots, charging) {
  const v = Math.abs(speedKnots)
  if (v < 0.05 && !charging) return 0
  return CONSUMPTION.dieselBase + CONSUMPTION.dieselCubic * v ** 3 + (charging ? CONSUMPTION.dieselChargeExtra : 0)
}

export function batteryPerHour(speedKnots) {
  return CONSUMPTION.batteryHotel + CONSUMPTION.batteryCubic * Math.abs(speedKnots) ** 3
}

/** Hydrophon */
export const HYDROPHONE = { rangeNm: 25, maxOwnSpeed: 5, bearingError: 3 }
