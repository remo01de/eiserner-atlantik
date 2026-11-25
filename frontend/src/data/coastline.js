// Küstenlinien aus Natural Earth (world-atlas, 1:50 Mio.), auf den Nordatlantik beschnitten.
import { feature } from 'topojson-client'
import land from 'world-atlas/land-50m.json'

const VIEW = { latMin: 30, latMax: 78, lonMin: -75, lonMax: 40 }

function ringBounds(ring) {
  let latMin = 90, latMax = -90, lonMin = 180, lonMax = -180
  for (const [lon, lat] of ring) {
    if (lat < latMin) latMin = lat
    if (lat > latMax) latMax = lat
    if (lon < lonMin) lonMin = lon
    if (lon > lonMax) lonMax = lon
  }
  return { latMin, latMax, lonMin, lonMax }
}

function intersects(b) {
  return !(b.latMax < VIEW.latMin || b.latMin > VIEW.latMax || b.lonMax < VIEW.lonMin || b.lonMin > VIEW.lonMax)
}

/** Liste von Landpolygonen: { rings: [[[lon, lat], ...], ...], bounds } */
export const LAND_POLYGONS = (() => {
  const geo = feature(land, land.objects.land)
  const out = []
  for (const f of geo.features) {
    const g = f.geometry
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const rings of polys) {
      const bounds = ringBounds(rings[0])
      if (intersects(bounds)) out.push({ rings, bounds })
    }
  }
  return out
})()
