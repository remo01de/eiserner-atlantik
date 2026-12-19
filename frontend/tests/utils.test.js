import { describe, it, expect } from 'vitest'
import { distanceNm, bearingDeg, movePosition, interceptSolution, normalize180, toLocalNm } from '../src/utils/geo.js'
import { latLonToGrid, gridToLatLon, SQUARE_CODES } from '../src/utils/marineGrid.js'
import { angleOnBow, firingSolution, visualRangeNm, dayPhase, stadimeterRange } from '../src/utils/ballistics.js'
import { sunElevationDeg } from '../src/utils/astro.js'

describe('geo', () => {
  it('1° Breite entspricht 60 sm', () => {
    expect(distanceNm(50, -10, 51, -10)).toBeCloseTo(60, 1)
  })
  it('Peilung nach Osten ist ~90°', () => {
    expect(bearingDeg(0, 0, 0, 1)).toBeCloseTo(90, 5)
  })
  it('Koppelort und Distanz sind konsistent', () => {
    const p = movePosition(50, -15, 45, 10)
    expect(distanceNm(50, -15, p.lat, p.lon)).toBeCloseTo(10, 1)
    expect(bearingDeg(50, -15, p.lat, p.lon)).toBeCloseTo(45, 0)
  })
  it('Abfangkurs trifft das bewegte Ziel', () => {
    const own = { lat: 50, lon: -20 }
    const target = { lat: 50.5, lon: -19, course: 270, speed: 8 }
    const sol = interceptSolution(own, target, 14)
    expect(sol).not.toBeNull()
    const ownEnd = movePosition(own.lat, own.lon, sol.course, 14 * sol.timeHours)
    const tgtEnd = movePosition(target.lat, target.lon, target.course, 8 * sol.timeHours)
    expect(distanceNm(ownEnd.lat, ownEnd.lon, tgtEnd.lat, tgtEnd.lon)).toBeLessThan(0.3)
  })
  it('Abfangen unmöglich, wenn Ziel schneller davonläuft', () => {
    const sol = interceptSolution({ lat: 50, lon: -20 }, { lat: 50.5, lon: -20, course: 0, speed: 12 }, 6)
    expect(sol).toBeNull()
  })
})

describe('marineGrid', () => {
  it('alle Großquadrate sind eindeutig', () => {
    const flat = SQUARE_CODES.flat()
    expect(new Set(flat).size).toBe(flat.length)
  })
  it('Lorient liegt in BF', () => {
    expect(latLonToGrid(47.74, -3.37).square).toBe('BF')
  })
  it('Rundreise lat/lon -> Quadrat -> Mittelpunkt bleibt im selben Quadrat', () => {
    for (const [lat, lon] of [[51.2, -14.5], [60, -25], [43, 10], [67.9, -39.9]]) {
      const g = latLonToGrid(lat, lon)
      const c = gridToLatLon(g.label)
      expect(latLonToGrid(c.lat, c.lon).label).toBe(g.label)
      expect(c.bounds.latMin).toBeLessThanOrEqual(lat)
      expect(c.bounds.latMax).toBeGreaterThanOrEqual(lat)
    }
  })
  it('außerhalb der Karte -> null', () => {
    expect(latLonToGrid(30, -20)).toBeNull()
  })
})

describe('ballistics', () => {
  it('Lagewinkel: Ziel läuft quer nach Osten, wir stehen nördlich -> Backbord 90', () => {
    // Ziel liegt südlich von uns (Peilung 180), läuft nach Osten
    expect(angleOnBow(180, 90)).toBeCloseTo(-90, 5)
    expect(angleOnBow(0, 90)).toBeCloseTo(90, 5)
  })

  it('Sinussatz-Lösung stimmt mit numerischer Abfangrechnung überein', () => {
    const cases = [
      { ownHeading: 0, trueBearing: 30, rangeMeters: 1500, targetCourse: 270, targetSpeedKnots: 9, torpedoSpeedKnots: 30 },
      { ownHeading: 300, trueBearing: 280, rangeMeters: 2500, targetCourse: 10, targetSpeedKnots: 7, torpedoSpeedKnots: 44 },
      { ownHeading: 90, trueBearing: 135, rangeMeters: 800, targetCourse: 60, targetSpeedKnots: 12, torpedoSpeedKnots: 30 },
    ]
    for (const c of cases) {
      const s = firingSolution(c)
      expect(s.valid).toBe(true)
      // Ziel und Torpedo nach Laufzeit vergleichen (lokale Ebene, Meter)
      const kn = 1852 / 3600
      const t = s.runTimeSeconds
      const tx = c.rangeMeters * Math.sin((c.trueBearing * Math.PI) / 180) + c.targetSpeedKnots * kn * t * Math.sin((c.targetCourse * Math.PI) / 180)
      const ty = c.rangeMeters * Math.cos((c.trueBearing * Math.PI) / 180) + c.targetSpeedKnots * kn * t * Math.cos((c.targetCourse * Math.PI) / 180)
      const px = c.torpedoSpeedKnots * kn * t * Math.sin((s.aimBearing * Math.PI) / 180)
      const py = c.torpedoSpeedKnots * kn * t * Math.cos((s.aimBearing * Math.PI) / 180)
      expect(Math.hypot(tx - px, ty - py)).toBeLessThan(1)
      expect(normalize180(c.ownHeading + s.gyroAngle - s.aimBearing)).toBeCloseTo(0, 6)
    }
  })

  it('Ziel direkt voraus auf Gegenkurs: kein Vorhalt', () => {
    const s = firingSolution({ ownHeading: 0, trueBearing: 0, rangeMeters: 1000, targetCourse: 180, targetSpeedKnots: 10, torpedoSpeedKnots: 30 })
    expect(s.leadAngle).toBeCloseTo(0, 6)
    expect(s.runDistanceMeters).toBeCloseTo(750, 3)
  })

  it('Sichtweite: Tag ohne Nebel aufgetaucht = 14 sm, Sehrohr eingefahren = 0', () => {
    expect(visualRangeNm(30, 0, 1)).toBe(14)
    expect(visualRangeNm(30, 0.5, 0)).toBe(0)
    expect(visualRangeNm(-20, 0, 1)).toBe(2.5)
    expect(dayPhase(-5)).toBe('dusk')
  })

  it('Stadimeter: 30 m Mast unter 1° -> ~1719 m', () => {
    expect(stadimeterRange(30, 1)).toBeCloseTo(1718.7, 0)
  })
})

describe('astro', () => {
  it('Mittags im Sommer steht die Sonne hoch, nachts tief', () => {
    const noon = Date.parse('1941-06-21T12:00:00Z')
    const midnight = Date.parse('1941-06-21T00:00:00Z')
    expect(sunElevationDeg(noon, 47.7, -3.4)).toBeGreaterThan(55)
    expect(sunElevationDeg(midnight, 47.7, -3.4)).toBeLessThan(-10)
  })
})

describe('toLocalNm', () => {
  it('liefert Ost/Nord-Achsen', () => {
    const p = toLocalNm(50, -10, 51, -10)
    expect(p.x).toBeCloseTo(0, 6)
    expect(p.y).toBeCloseTo(60, 6)
  })
})

import { sunPosition } from '../src/utils/astro.js'
import { contactIcon, formatContactLine, formatCourse } from '../src/utils/format.js'

describe('Sonnenazimut', () => {
  it('Sonne steht mittags im Süden, morgens im Osten', () => {
    // Lorient, Ortsmittag ≈ 12:14 UTC
    expect(sunPosition(Date.parse('1941-06-21T12:14:00Z'), 47.7, -3.4).azimuth).toBeGreaterThan(170)
    expect(sunPosition(Date.parse('1941-06-21T12:14:00Z'), 47.7, -3.4).azimuth).toBeLessThan(190)
    const morning = sunPosition(Date.parse('1941-06-21T06:00:00Z'), 47.7, -3.4).azimuth
    expect(morning).toBeGreaterThan(60)
    expect(morning).toBeLessThan(110)
  })
})

describe('Kontakt-Formatierung', () => {
  const uboat = { lat: 50, lon: -15 }

  it('verlorener reiner Horchkontakt ohne Koordinaten liefert niemals NaN', () => {
    const c = { source: 'hydrophone', lost: true, bearing: 312.4, lat: null, lon: null }
    const line = formatContactLine(c, uboat)
    expect(line).toBe('Letzte Horchpeilung 312°')
    expect(line).not.toContain('NaN')
    expect(contactIcon(c)).toBe('hearing')
  })

  it('verlorener Horchkontakt ohne Peilung liefert sauberen Fallback', () => {
    const c = { source: 'hydrophone', lost: true, bearing: undefined }
    expect(formatContactLine(c, uboat)).toBe('Letzte Peilung unbekannt')
    expect(formatCourse(undefined)).toBe('–')
  })

  it('aktiver Horchkontakt zeigt Horchpeilung und hearing-Icon', () => {
    const c = { source: 'hydrophone', lost: false, bearing: 58 }
    expect(formatContactLine(c, uboat)).toBe('Horchpeilung 058°')
    expect(contactIcon(c)).toBe('hearing')
  })

  it('verlorener Sichtkontakt mit Koordinaten zeigt Peilung, Distanz und Kurs', () => {
    const c = { source: 'visual', lost: true, lat: 50.1, lon: -15, course: 90, speed: 7, state: 'ok' }
    const line = formatContactLine(c, uboat)
    expect(line).toContain('000°')
    expect(line).toContain('6.0 sm')
    expect(line).toContain('Kurs 090° · 7 kn')
    expect(contactIcon(c)).toBe('visibility')
  })

  it('gestopptes beschädigtes Schiff wird als gestoppt · beschädigt angezeigt', () => {
    const c = { source: 'visual', lost: false, lat: 50.05, lon: -15, course: 45, speed: 0, state: 'damaged' }
    expect(formatContactLine(c, uboat)).toContain('gestoppt · beschädigt')
  })
})
