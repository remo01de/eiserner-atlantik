// 2D-Seekarte (HTML5 Canvas, Mercator-Projektion).
import { LAND_POLYGONS } from '../data/coastline.js'
import { PORTS } from '../data/ports.js'
import { DEG, distanceNm, movePosition } from '../utils/geo.js'
import {
  CELL_LAT, CELL_LON, GRID_BOUNDS, GRID_COLS, GRID_ROWS, SQUARE_CODES, SUB_DIVISIONS, gridToLatLon,
} from '../utils/marineGrid.js'
import { formatEta, formatShortDateTime, formatTime } from '../utils/format.js'
import { HYDROPHONE } from './uboatSpecs.js'

const COLORS = {
  seaTop: '#0d1516',
  seaBottom: '#091011',
  land: '#1c221c',
  landEdge: '#5b6654',
  gridMajor: 'rgba(186, 165, 118, 0.22)',
  gridMinor: 'rgba(186, 165, 118, 0.07)',
  gridLabel: 'rgba(200, 157, 84, 0.58)',
  subLabel: 'rgba(200, 157, 84, 0.28)',
  own: '#9ec7a6',
  track: 'rgba(158, 199, 166, 0.45)',
  waypoint: '#e5a93c',
  contact: '#e5a93c',
  hydro: 'rgba(158, 199, 166, 0.72)',
  bdu: '#e05246',
  ruler: '#e8e0cc',
  port: '#b5afa0',
  portAxis: '#878377',
}

const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace'
const FONT_LABEL = '"Barlow Condensed", "Arial Narrow", sans-serif'

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2))
const invMercY = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / DEG

export class MapView {
  constructor() {
    this.centerLat = 51
    this.centerLon = -14
    this.scale = 2000 // Pixel pro Radiant
    this.width = 800
    this.height = 600
  }

  setSize(w, h) {
    this.width = w
    this.height = h
  }

  project(lat, lon) {
    return {
      x: (lon - this.centerLon) * DEG * this.scale + this.width / 2,
      y: (mercY(this.centerLat) - mercY(lat)) * this.scale + this.height / 2,
    }
  }

  unproject(x, y) {
    const lon = this.centerLon + (x - this.width / 2) / this.scale / DEG
    const lat = invMercY(mercY(this.centerLat) - (y - this.height / 2) / this.scale)
    return { lat, lon }
  }

  /** Pixel pro Seemeile an einer Breite. */
  pxPerNm(lat) {
    return (this.scale * DEG) / 60 / Math.cos(lat * DEG)
  }

  zoomAt(factor, x, y) {
    const before = this.unproject(x, y)
    const minScale = this.width / (80 * DEG)
    const maxScale = this.width / (0.25 * DEG)
    this.scale = Math.min(maxScale, Math.max(minScale, this.scale * factor))
    const after = this.unproject(x, y)
    this.centerLon += before.lon - after.lon
    this.centerLat += before.lat - after.lat
    this.clamp()
  }

  panBy(dx, dy) {
    const c = this.unproject(this.width / 2 - dx, this.height / 2 - dy)
    this.centerLat = c.lat
    this.centerLon = c.lon
    this.clamp()
  }

  clamp() {
    this.centerLat = Math.min(74, Math.max(34, this.centerLat))
    this.centerLon = Math.min(30, Math.max(-60, this.centerLon))
  }

  key() {
    return `${this.centerLat.toFixed(5)}|${this.centerLon.toFixed(5)}|${this.scale.toFixed(2)}|${this.width}|${this.height}`
  }

  visibleBounds() {
    const tl = this.unproject(0, 0)
    const br = this.unproject(this.width, this.height)
    return { latMin: br.lat, latMax: tl.lat, lonMin: tl.lon, lonMax: br.lon }
  }
}

export class MapRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas, view) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.view = view
    this.staticCanvas = document.createElement('canvas')
    this.staticKey = ''
    this.dpr = 1
  }

  resize(w, h, dpr) {
    this.dpr = dpr
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
    this.staticCanvas.width = this.canvas.width
    this.staticCanvas.height = this.canvas.height
    this.view.setSize(w, h)
    this.staticKey = ''
  }

  // -------------------------------------------------------------------------
  // Statische Ebene: Meer, Land, Marinequadrate, Häfen
  // -------------------------------------------------------------------------

  renderStatic() {
    const v = this.view
    const ctx = this.staticCanvas.getContext('2d')
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const { width: w, height: h } = v

    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, COLORS.seaTop)
    g.addColorStop(1, COLORS.seaBottom)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    this.drawGrid(ctx)
    this.drawLand(ctx)
    this.drawGridLabels(ctx)
    this.drawPorts(ctx)
  }

  drawLand(ctx) {
    const v = this.view
    const b = v.visibleBounds()
    const margin = 1
    ctx.beginPath()
    for (const poly of LAND_POLYGONS) {
      const pb = poly.bounds
      if (pb.latMax < b.latMin - margin || pb.latMin > b.latMax + margin || pb.lonMax < b.lonMin - margin || pb.lonMin > b.lonMax + margin) continue
      for (const ring of poly.rings) {
        let lastX = Infinity
        let lastY = Infinity
        for (let i = 0; i < ring.length; i++) {
          const p = v.project(ring[i][1], ring[i][0])
          if (i === 0) {
            ctx.moveTo(p.x, p.y)
          } else if (Math.abs(p.x - lastX) + Math.abs(p.y - lastY) < 0.8 && i < ring.length - 1) {
            continue // Punkte unter einem Pixel überspringen
          } else {
            ctx.lineTo(p.x, p.y)
          }
          lastX = p.x
          lastY = p.y
        }
        ctx.closePath()
      }
    }
    ctx.fillStyle = COLORS.land
    ctx.fill('evenodd')
    ctx.strokeStyle = COLORS.landEdge
    ctx.lineWidth = 0.8
    ctx.stroke()
  }

  drawGrid(ctx) {
    const v = this.view
    const tl = v.project(GRID_BOUNDS.latMax, GRID_BOUNDS.lonMin)
    const br = v.project(GRID_BOUNDS.latMin, GRID_BOUNDS.lonMax)
    const cellPx = (br.x - tl.x) / GRID_COLS
    const showSub = cellPx / SUB_DIVISIONS > 14

    ctx.lineWidth = 1
    if (showSub) {
      ctx.strokeStyle = COLORS.gridMinor
      ctx.beginPath()
      for (let i = 0; i <= GRID_COLS * SUB_DIVISIONS; i++) {
        const lon = GRID_BOUNDS.lonMin + (i * CELL_LON) / SUB_DIVISIONS
        const x = Math.round(v.project(GRID_BOUNDS.latMin, lon).x) + 0.5
        ctx.moveTo(x, tl.y)
        ctx.lineTo(x, br.y)
      }
      for (let i = 0; i <= GRID_ROWS * SUB_DIVISIONS; i++) {
        const lat = GRID_BOUNDS.latMax - (i * CELL_LAT) / SUB_DIVISIONS
        const y = Math.round(v.project(lat, GRID_BOUNDS.lonMin).y) + 0.5
        ctx.moveTo(tl.x, y)
        ctx.lineTo(br.x, y)
      }
      ctx.stroke()
    }

    ctx.strokeStyle = COLORS.gridMajor
    ctx.beginPath()
    for (let c = 0; c <= GRID_COLS; c++) {
      const x = Math.round(v.project(GRID_BOUNDS.latMin, GRID_BOUNDS.lonMin + c * CELL_LON).x) + 0.5
      ctx.moveTo(x, tl.y)
      ctx.lineTo(x, br.y)
    }
    for (let r = 0; r <= GRID_ROWS; r++) {
      const y = Math.round(v.project(GRID_BOUNDS.latMax - r * CELL_LAT, GRID_BOUNDS.lonMin).y) + 0.5
      ctx.moveTo(tl.x, y)
      ctx.lineTo(br.x, y)
    }
    ctx.stroke()
  }

  drawGridLabels(ctx) {
    const v = this.view
    const tl = v.project(GRID_BOUNDS.latMax, GRID_BOUNDS.lonMin)
    const br = v.project(GRID_BOUNDS.latMin, GRID_BOUNDS.lonMax)
    const cellPx = (br.x - tl.x) / GRID_COLS
    const subPx = cellPx / SUB_DIVISIONS

    ctx.textBaseline = 'top'
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const p = v.project(GRID_BOUNDS.latMax - r * CELL_LAT, GRID_BOUNDS.lonMin + c * CELL_LON)
        if (p.x > v.width || p.y > v.height || p.x + cellPx < 0) continue
        ctx.fillStyle = COLORS.gridLabel
        ctx.font = `700 ${Math.max(12, Math.min(30, cellPx / 9))}px ${FONT_LABEL}`
        ctx.fillText(SQUARE_CODES[r][c], p.x + 6, p.y + 5)

        if (subPx > 52) {
          ctx.fillStyle = COLORS.subLabel
          ctx.font = `10px ${FONT_MONO}`
          for (let sr = 0; sr < SUB_DIVISIONS; sr++) {
            for (let sc = 0; sc < SUB_DIVISIONS; sc++) {
              if (sr === 0 && sc === 0) continue
              const sp = v.project(
                GRID_BOUNDS.latMax - r * CELL_LAT - (sr * CELL_LAT) / SUB_DIVISIONS,
                GRID_BOUNDS.lonMin + c * CELL_LON + (sc * CELL_LON) / SUB_DIVISIONS,
              )
              if (sp.x < -subPx || sp.y < -subPx || sp.x > v.width || sp.y > v.height) continue
              ctx.fillText(`${sr + 1}${sc + 1}`, sp.x + 3, sp.y + 3)
            }
          }
        }
      }
    }
  }

  drawPorts(ctx) {
    const v = this.view
    ctx.font = `500 12px ${FONT_LABEL}`
    ctx.textBaseline = 'middle'
    for (const port of PORTS) {
      const p = v.project(port.lat, port.lon)
      if (p.x < -50 || p.y < -20 || p.x > v.width + 50 || p.y > v.height + 20) continue
      ctx.fillStyle = port.side === 'axis' ? COLORS.own : COLORS.port
      if (port.side === 'axis') {
        ctx.fillRect(p.x - 3, p.y - 3, 6, 6)
      } else {
        ctx.beginPath()
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = port.side === 'axis' ? '#7dd3fc' : COLORS.port
      ctx.fillText(port.name.toUpperCase(), p.x + 7, p.y)
    }
  }

  // -------------------------------------------------------------------------
  // Dynamische Ebene
  // -------------------------------------------------------------------------

  /**
   * @param {object} s Zeichenzustand (Store + UI)
   */
  render(s) {
    const key = this.view.key()
    if (key !== this.staticKey) {
      this.renderStatic()
      this.staticKey = key
    }
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(this.staticCanvas, 0, 0)
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    this.drawRanges(ctx, s)
    this.drawTrack(ctx, s.uboat)
    this.drawHydrophoneBearings(ctx, s)
    this.drawMarkers(ctx, s)
    this.drawLiveConvoys(ctx, s)
    this.drawContacts(ctx, s)
    this.drawWolfpack(ctx, s)
    this.drawTorpedoPreview(ctx, s)
    this.drawTorpedoes(ctx, s)
    this.drawWaypoints(ctx, s.uboat, s.now)
    this.drawOwnBoat(ctx, s.uboat)
    if (s.intercept) this.drawIntercept(ctx, s)
    if (s.ruler) this.drawRuler(ctx, s.ruler, s.uboat)
    this.drawScaleBar(ctx)
  }

  circleNm(ctx, lat, lon, nm) {
    const p = this.view.project(lat, lon)
    ctx.beginPath()
    ctx.arc(p.x, p.y, Math.max(0, nm * this.view.pxPerNm(lat)), 0, Math.PI * 2)
  }

  drawRanges(ctx, s) {
    const u = s.uboat
    if (s.env.ownVisualRangeNm > 0) {
      this.circleNm(ctx, u.lat, u.lon, s.env.ownVisualRangeNm)
      ctx.fillStyle = 'rgba(56, 189, 248, 0.05)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)'
      ctx.setLineDash([2, 4])
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (s.env.hydrophoneActive) {
      this.circleNm(ctx, u.lat, u.lon, HYDROPHONE.rangeNm)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)'
      ctx.setLineDash([8, 6])
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  drawTrack(ctx, u) {
    if (u.track.length < 1) return
    const v = this.view
    ctx.strokeStyle = COLORS.track
    ctx.lineWidth = 1.2
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    u.track.forEach((pt, i) => {
      const p = v.project(pt.lat, pt.lon)
      if (i === 0) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    })
    const cur = v.project(u.lat, u.lon)
    ctx.lineTo(cur.x, cur.y)
    ctx.stroke()
    ctx.setLineDash([])
  }

  drawWaypoints(ctx, u, now) {
    if (!u.waypoints.length) return
    const v = this.view
    const start = v.project(u.lat, u.lon)
    ctx.strokeStyle = COLORS.waypoint
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    for (const wp of u.waypoints) {
      const p = v.project(wp.lat, wp.lon)
      ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
    const spd = Math.abs(u.speedKnots) > 0.3 ? Math.abs(u.speedKnots) : Math.abs(u.targetSpeedKnots)
    let cumNm = 0
    let prev = { lat: u.lat, lon: u.lon }
    ctx.font = `600 10px ${FONT_MONO}`
    ctx.textBaseline = 'middle'
    u.waypoints.forEach((wp, i) => {
      cumNm += distanceNm(prev.lat, prev.lon, wp.lat, wp.lon)
      prev = wp
      const p = v.project(wp.lat, wp.lon)
      ctx.fillStyle = '#0b1622'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = COLORS.waypoint
      ctx.stroke()
      ctx.fillStyle = COLORS.waypoint
      ctx.textAlign = 'center'
      ctx.fillText(String(i + 1), p.x, p.y + 0.5)
      ctx.textAlign = 'left'
      if (spd > 0.3 && now != null) {
        const etaMs = now + (cumNm / spd) * 3600000
        this.label(ctx, `ETA ${formatEta(etaMs, now)}`, p.x + 10, p.y, COLORS.waypoint, 10)
      }
    })
  }

  /** Gespeicherte Horchpeilungen mit Zeitstempel für Kreuzpeilungen. */
  drawHydrophoneBearings(ctx, s) {
    const list = s.hydrophoneBearings
    if (!list?.length) return
    const v = this.view
    for (const b of list) {
      const a = v.project(b.lat, b.lon)
      const end = movePosition(b.lat, b.lon, b.bearing, HYDROPHONE.rangeNm)
      const e = v.project(end.lat, end.lon)
      ctx.strokeStyle = 'rgba(116, 196, 176, 0.55)'
      ctx.lineWidth = 1.2
      ctx.setLineDash([7, 4])
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(e.x, e.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(116, 196, 176, 0.85)'
      ctx.beginPath()
      ctx.arc(a.x, a.y, 2.5, 0, Math.PI * 2)
      ctx.fill()
      const mid = movePosition(b.lat, b.lon, b.bearing, HYDROPHONE.rangeNm * 0.55)
      const mp = v.project(mid.lat, mid.lon)
      this.label(
        ctx,
        `${String(Math.round(b.bearing) % 360).padStart(3, '0')}° · ${formatTime(b.timeMs)}`,
        mp.x + 6,
        mp.y,
        'rgba(158, 220, 200, 0.88)',
        10,
      )
    }
  }

  /** Grafische Vorschau der berechneten Torpedobahn(en) aus dem TVhRe. */
  drawTorpedoPreview(ctx, s) {
    const prev = s.tdcPreview
    if (!prev?.tracks?.length) return
    const v = this.view
    const own = v.project(s.uboat.lat, s.uboat.lon)
    const stroke = !prev.valid
      ? 'rgba(224, 82, 70, 0.7)'
      : prev.quality === 'estimated'
        ? 'rgba(229, 169, 60, 0.78)'
        : 'rgba(116, 196, 118, 0.85)'
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.4
    ctx.setLineDash([5, 4])
    for (const tr of prev.tracks) {
      const ep = v.project(tr.endLat, tr.endLon)
      ctx.beginPath()
      ctx.moveTo(own.x, own.y)
      ctx.lineTo(ep.x, ep.y)
      ctx.stroke()
    }
    ctx.setLineDash([])
    if (prev.targetLat != null && prev.targetLon != null) {
      const tp = v.project(prev.targetLat, prev.targetLon)
      ctx.strokeStyle = stroke
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(tp.x - 5, tp.y)
      ctx.lineTo(tp.x + 5, tp.y)
      ctx.moveTo(tp.x, tp.y - 5)
      ctx.lineTo(tp.x, tp.y + 5)
      ctx.stroke()
    }
  }

  drawOwnBoat(ctx, u) {
    const v = this.view
    const p = v.project(u.lat, u.lon)
    // Kursvektor: 1 h Fahrt
    const ahead = movePosition(u.lat, u.lon, u.heading, Math.max(1, Math.abs(u.speedKnots)))
    const a = v.project(ahead.lat, ahead.lon)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(a.x, a.y)
    ctx.stroke()

    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(u.heading * DEG)
    ctx.beginPath()
    ctx.moveTo(0, -11)
    ctx.lineTo(5.5, 7)
    ctx.lineTo(0, 4)
    ctx.lineTo(-5.5, 7)
    ctx.closePath()
    const submerged = u.depthMeters > 1.5
    ctx.fillStyle = submerged ? 'rgba(56, 189, 248, 0.25)' : COLORS.own
    ctx.strokeStyle = COLORS.own
    ctx.lineWidth = 1.4
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  drawMarkers(ctx, s) {
    const v = this.view
    for (const m of s.markers) {
      const mk = m.marker
      if (mk.area) {
        const g = gridToLatLon(mk.grid)
        if (!g) continue
        const a = v.project(g.bounds.latMax, g.bounds.lonMin)
        const b = v.project(g.bounds.latMin, g.bounds.lonMax)
        ctx.strokeStyle = COLORS.bdu
        ctx.lineWidth = 1.5
        ctx.setLineDash([6, 4])
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
        ctx.setLineDash([])
        ctx.fillStyle = 'rgba(239, 68, 68, 0.08)'
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        this.label(ctx, mk.label.toUpperCase(), a.x + 4, b.y + 12, COLORS.bdu)
        continue
      }
      const p = v.project(mk.lat, mk.lon)
      // Ortungsfehler
      this.circleNm(ctx, mk.lat, mk.lon, mk.errorNm)
      ctx.fillStyle = 'rgba(239, 68, 68, 0.07)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)'
      ctx.setLineDash([4, 4])
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.setLineDash([])
      // Kreuz
      ctx.strokeStyle = COLORS.bdu
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(p.x - 6, p.y - 6)
      ctx.lineTo(p.x + 6, p.y + 6)
      ctx.moveTo(p.x + 6, p.y - 6)
      ctx.lineTo(p.x - 6, p.y + 6)
      ctx.stroke()
      // Koppelort jetzt (geschätzt) mit altersabhängig wachsendem Unsicherheitskreis
      const est = estimateMarkerPosition(mk, s.now)
      const e = v.project(est.lat, est.lon)
      const ageHours = Math.max(0, (s.now - mk.timeMs) / 3600000)
      const uncNm = Math.min(90, (mk.errorNm ?? 6) + ageHours * Math.max(1.2, (mk.speed || 6) * 0.22))
      if (ageHours > 0.25) {
        this.circleNm(ctx, est.lat, est.lon, uncNm)
        ctx.fillStyle = 'rgba(239, 68, 68, 0.045)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.38)'
        ctx.setLineDash([3, 5])
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.strokeStyle = COLORS.bdu
      ctx.setLineDash([5, 4])
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(e.x, e.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(e.x, e.y, 5, 0, Math.PI * 2)
      ctx.stroke()
      const ahead = movePosition(est.lat, est.lon, mk.course, mk.speed * 2)
      const ap = v.project(ahead.lat, ahead.lon)
      this.arrow(ctx, e.x, e.y, ap.x, ap.y, COLORS.bdu)
      const dy = e.y - p.y
      const sep = Math.hypot(e.x - p.x, dy)
      // Meldungs-Label gegenüber dem Koppel-Vektor absetzen, damit beide Beschriftungen lesbar bleiben
      const labelY = dy < 0 ? p.y + 14 : p.y - 12
      this.label(ctx, `${mk.label} · ${formatShortDateTime(mk.timeMs)}`, p.x + 10, labelY, COLORS.bdu)
      if (sep >= 28) {
        const estY = dy < 0 ? e.y - 12 : e.y + 14
        this.label(ctx, `geschätzt (±${Math.round(uncNm)} sm)`, e.x + 8, estY, 'rgba(239,68,68,0.8)', 10)
      }
    }
  }

  drawContacts(ctx, s) {
    const v = this.view
    const u = s.uboat
    const own = v.project(u.lat, u.lon)
    for (const c of s.contacts) {
      if (c.source === 'hydrophone' && !c.lost) {
        const end = movePosition(u.lat, u.lon, c.bearing, HYDROPHONE.rangeNm)
        const e = v.project(end.lat, end.lon)
        ctx.strokeStyle = COLORS.hydro
        ctx.lineWidth = 1.2
        ctx.setLineDash([6, 4])
        ctx.beginPath()
        ctx.moveTo(own.x, own.y)
        ctx.lineTo(e.x, e.y)
        ctx.stroke()
        ctx.setLineDash([])
        this.label(ctx, `Horchpeilung ${String(Math.round(c.bearing)).padStart(3, '0')}°`, e.x + 6, e.y, COLORS.hydro, 10)
        continue
      }
      if (c.lat == null) continue
      const p = v.project(c.lat, c.lon)
      if (c.lost && c.lastMs != null) {
        const lostHours = Math.max(0, (s.now - c.lastMs) / 3600000)
        const uncNm = Math.min(45, 1 + lostHours * Math.max(2, (c.speed || 6) * 0.5))
        this.circleNm(ctx, c.lat, c.lon, uncNm)
        ctx.fillStyle = 'rgba(229, 169, 60, 0.04)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(229, 169, 60, 0.35)'
        ctx.setLineDash([3, 4])
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.setLineDash([])
      }
      const alpha = c.lost ? 0.45 : 1
      ctx.globalAlpha = alpha
      // Kursvektor 1 h (nur wenn das Ziel Fahrt macht)
      if (c.speed > 0.2) {
        const ahead = movePosition(c.lat, c.lon, c.course, c.speed)
        const a = v.project(ahead.lat, ahead.lon)
        this.arrow(ctx, p.x, p.y, a.x, a.y, COLORS.contact)
      }
      // Symbol
      ctx.fillStyle = c.lost ? 'transparent' : COLORS.contact
      ctx.strokeStyle = COLORS.contact
      ctx.lineWidth = 1.5
      ctx.beginPath()
      const r = c.kind === 'convoy' ? 7 : 5
      ctx.moveTo(p.x, p.y - r)
      ctx.lineTo(p.x + r, p.y)
      ctx.lineTo(p.x, p.y + r)
      ctx.lineTo(p.x - r, p.y)
      ctx.closePath()
      if (!c.lost) ctx.fill()
      ctx.stroke()
      const stateTag =
        c.state === 'sinking' ? ' · sinkt' : c.state === 'damaged' ? (c.speed < 0.2 ? ' · gestoppt' : ' · beschädigt') : ''
      const age = c.lost ? ` · zuletzt ${formatShortDateTime(c.lastMs)}` : ''
      this.label(ctx, `${c.label}${c.lost ? ' ?' : ''}${stateTag}${age}`, p.x + 10, p.y - 9, COLORS.contact)
      ctx.globalAlpha = 1
    }
  }

  /** Im Einsteiger-Modus zeigt die Karte die ungefähre Echtzeit-Lage aktiver Geleitzüge als taktische Hilfe. */
  drawLiveConvoys(ctx, s) {
    if (!s.liveConvoys?.length) return
    const v = this.view
    const contacted = new Set((s.contacts ?? []).filter((c) => !c.lost).map((c) => c.entityId))
    for (const cv of s.liveConvoys) {
      if (contacted.has(cv.id)) continue
      const p = v.project(cv.lat, cv.lon)
      if (p.x < -30 || p.y < -30 || p.x > v.width + 30 || p.y > v.height + 30) continue
      const rad = ((cv.course ?? 0) * Math.PI) / 180
      ctx.save()
      ctx.globalAlpha = 0.55
      this.arrow(ctx, p.x, p.y, p.x + Math.sin(rad) * 26, p.y - Math.cos(rad) * 26, '#fb923c')
      ctx.strokeStyle = '#fb923c'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2)
      ctx.stroke()
      this.label(ctx, `${cv.name} (${cv.ships?.length ?? 0})`, p.x + 10, p.y - 8, '#fdba74', 11)
      ctx.restore()
    }
  }

  /** Verbündete Rudel-U-Boote (Wolfspacktaktik) in Cyan auf der Seekarte. */
  drawWolfpack(ctx, s) {
    if (!s.wolfpack?.length) return
    const v = this.view
    const stateLabel = { APPROACH: 'läuft an', SHADOW: 'Fühlung', ATTACK: 'greift an', DISENGAGE: 'löst sich' }
    for (const b of s.wolfpack) {
      const p = v.project(b.lat, b.lon)
      if (p.x < -30 || p.y < -30 || p.x > v.width + 30 || p.y > v.height + 30) continue
      const rad = (b.course * Math.PI) / 180
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(rad)
      ctx.fillStyle = '#22d3ee'
      ctx.strokeStyle = '#083344'
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.moveTo(0, -9)
      ctx.lineTo(4.5, 6)
      ctx.lineTo(0, 3)
      ctx.lineTo(-4.5, 6)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
      this.label(ctx, `${b.name} · ${stateLabel[b.state] ?? b.state}`, p.x + 10, p.y - 6, '#67e8f9', 11)
    }
  }

  drawTorpedoes(ctx, s) {
    const v = this.view
    for (const t of s.torpedoes ?? []) {
      const a = v.project(t.startLat, t.startLon)
      const b = v.project(t.lat, t.lon)
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)'
      ctx.lineWidth = 1.2
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#e2e8f0'
      ctx.beginPath()
      ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  drawRuler(ctx, ruler) {
    const v = this.view
    const a = v.project(ruler.from.lat, ruler.from.lon)
    const b = v.project(ruler.to.lat, ruler.to.lon)
    ctx.strokeStyle = COLORS.ruler
    ctx.lineWidth = 1.2
    ctx.setLineDash([8, 4])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    ctx.setLineDash([])
    for (const p of [a, b]) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.ruler
      ctx.fill()
    }
    const lines = ruler.lines ?? []
    lines.forEach((t, i) => this.label(ctx, t, b.x + 10, b.y + 4 + i * 14, COLORS.ruler, 11))
  }

  drawIntercept(ctx, s) {
    const ic = s.intercept
    if (!ic.solution) return
    const v = this.view
    const own = v.project(s.uboat.lat, s.uboat.lon)
    const ip = v.project(ic.solution.lat, ic.solution.lon)
    const tp = v.project(ic.target.lat, ic.target.lon)
    ctx.strokeStyle = COLORS.waypoint
    ctx.lineWidth = 1.5
    ctx.setLineDash([10, 5])
    ctx.beginPath()
    ctx.moveTo(own.x, own.y)
    ctx.lineTo(ip.x, ip.y)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)'
    ctx.setLineDash([2, 4])
    ctx.beginPath()
    ctx.moveTo(tp.x, tp.y)
    ctx.lineTo(ip.x, ip.y)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = COLORS.waypoint
    ctx.beginPath()
    ctx.arc(ip.x, ip.y, 8, 0, Math.PI * 2)
    ctx.moveTo(ip.x - 12, ip.y)
    ctx.lineTo(ip.x + 12, ip.y)
    ctx.moveTo(ip.x, ip.y - 12)
    ctx.lineTo(ip.x, ip.y + 12)
    ctx.stroke()
    this.label(ctx, 'Treffpunkt', ip.x + 12, ip.y - 10, COLORS.waypoint)
  }

  drawScaleBar(ctx) {
    const v = this.view
    const lat = v.centerLat
    const pxNm = v.pxPerNm(lat)
    const options = [1, 2, 5, 10, 20, 50, 100, 200, 500]
    const nm = options.find((n) => n * pxNm > 80) ?? 500
    const len = nm * pxNm
    const x = 16
    const y = v.height - 18
    ctx.strokeStyle = '#94a3b8'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(x, y - 5)
    ctx.lineTo(x, y)
    ctx.lineTo(x + len, y)
    ctx.lineTo(x + len, y - 5)
    ctx.stroke()
    this.label(ctx, `${nm} sm`, x + len + 8, y - 2, '#94a3b8', 11)
  }

  arrow(ctx, x1, y1, x2, y2, color) {
    const ang = Math.atan2(y2 - y1, x2 - x1)
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - 7 * Math.cos(ang - 0.4), y2 - 7 * Math.sin(ang - 0.4))
    ctx.lineTo(x2 - 7 * Math.cos(ang + 0.4), y2 - 7 * Math.sin(ang + 0.4))
    ctx.closePath()
    ctx.fill()
  }

  label(ctx, text, x, y, color, size = 12) {
    ctx.font = `600 ${size}px ${FONT_LABEL}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(8, 16, 23, 0.85)'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }
}

/** Koppelort einer BdU-Meldung zum Zeitpunkt `nowMs`. */
export function estimateMarkerPosition(marker, nowMs) {
  if (marker.course == null || !marker.speed) return { lat: marker.lat, lon: marker.lon }
  const hours = Math.max(0, (nowMs - marker.timeMs) / 3600000)
  return movePosition(marker.lat, marker.lon, marker.course, marker.speed * hours)
}
