// Kenndaten Typ VII C und Verbrauchsmodell.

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

export function ordersFor(submerged) {
  return submerged ? SUBMERGED_ORDERS : SURFACE_ORDERS
}

export function translateOrder(key, submerged) {
  return (submerged ? TO_SUBMERGED : TO_SURFACE)[key] ?? 'stop'
}

export function orderKnots(key, submerged) {
  return ordersFor(submerged).find((o) => o.key === key)?.knots ?? 0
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
export function crushDepth(hullIntegrity) {
  return DEPTH.crush * (0.55 + 0.45 * Math.max(0, hullIntegrity) / 100)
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
