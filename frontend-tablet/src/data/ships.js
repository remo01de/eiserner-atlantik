// Schiffstypen und Namenslisten für den Konvoi-Generator.

export const MERCHANT_TYPES = [
  { type: 'Stückgutfrachter', model: 'freighter', brt: [3500, 7500], weight: 5, mastHeight: 28 },
  { type: 'Massengutfrachter', model: 'bulk', brt: [4000, 8000], weight: 3, mastHeight: 30 },
  { type: 'Tanker', model: 'tanker', brt: [6000, 11000], weight: 2, mastHeight: 32 },
  { type: 'Kühlschiff', model: 'freighter', brt: [5000, 9000], weight: 1, mastHeight: 30 },
  { type: 'Kleiner Frachter', model: 'small', brt: [1500, 3200], weight: 2, mastHeight: 22 },
]

export const ESCORT_TYPES = [
  { type: 'Korvette', model: 'corvette', speed: 16, weight: 4, length: 62, beam: 10.1, draft: 3.5, mastHeight: 22, tons: 925 },
  { type: 'Zerstörer', model: 'destroyer', speed: 30, weight: 3, length: 95, beam: 9.8, draft: 3.6, mastHeight: 25, tons: 1350 },
  { type: 'Sloop', model: 'sloop', speed: 19, weight: 2, length: 91, beam: 11.4, draft: 3.4, mastHeight: 24, tons: 1300 },
]

/**
 * Abmessungen eines Schiffs in Metern. Handelsschiffe skalieren mit der Tonnage
 * (L ≈ 4,6 · BRT^0,4 → 5 000 BRT ≈ 139 m).
 */
export function shipDimensions(ship) {
  const escort = ESCORT_TYPES.find((t) => t.type === ship.type)
  if (escort) {
    return { model: escort.model, length: escort.length, beam: escort.beam, draft: escort.draft, freeboard: 5, mastHeight: escort.mastHeight }
  }
  const t = MERCHANT_TYPES.find((m) => m.type === ship.type) ?? MERCHANT_TYPES[0]
  const tanker = t.model === 'tanker'
  const length = 4.6 * Math.pow(ship.brt || 5000, 0.4) * (tanker ? 1.05 : 1)
  return {
    model: t.model,
    length,
    beam: length / 7.3,
    draft: 0.055 * length + 1,
    freeboard: tanker ? 0.035 * length + 1.5 : 0.05 * length + 2,
    mastHeight: ship.mastHeight ?? t.mastHeight,
  }
}

/** Schwelle für den Untergang (Summe der Trefferwirkung). */
export function sinkThreshold(ship) {
  if (ESCORT_TYPES.some((t) => t.type === ship.type)) return 0.7
  if (ship.type === 'Tanker') return 1.5
  if ((ship.brt ?? 0) < 4000) return 0.75
  return 1.15
}

export function isEscortType(type) {
  return ESCORT_TYPES.some((t) => t.type === type)
}

const PREFIXES = ['Empire', 'City of', 'Port', 'Clan', 'Silver', 'British', 'Norse', 'Baron', 'King', 'Atlantic', 'Cape', 'Glen']
const SUFFIXES = [
  'Merchant', 'Star', 'Endeavour', 'Harbour', 'Ranger', 'Trader', 'Pioneer', 'Hope', 'Wanderer', 'Venture',
  'Coast', 'Heron', 'Falcon', 'Lantern', 'Meadow', 'Crest', 'Haven', 'Valley', 'Ridge', 'Bay', 'Forest', 'Spring',
]
const STANDALONE = [
  'Thornbury', 'Ashgrove', 'Kelvinside', 'Marlowe', 'Penrith', 'Dunmore', 'Rosalind', 'Kirkwall', 'Beaumaris',
  'Halcyon', 'Tregenna', 'Westmoor', 'Carradale', 'Ellerby', 'Nordkap', 'Fjellstad', 'Vestfold', 'Oranjestad',
  'Maasland', 'Kristiania', 'Larchmont', 'Galveston Star', 'Hudson Bay', 'Penobscot',
]
const ESCORT_NAMES = [
  'HMS Larkspur', 'HMS Hollyhock', 'HMS Gentian', 'HMS Marigold', 'HMS Primrose', 'HMS Verbena',
  'HMS Wolverine', 'HMS Walker', 'HMS Vanoc', 'HMS Stork', 'HMS Deptford', 'HMS Bluebell',
  'HMCS Chambly', 'HMCS Orillia', 'HMS Keppel', 'HMS Havelock', 'HMS Highlander', 'HMS Scarborough',
]

export function pickWeighted(list, rnd = Math.random) {
  const total = list.reduce((s, x) => s + x.weight, 0)
  let r = rnd() * total
  for (const item of list) {
    r -= item.weight
    if (r <= 0) return item
  }
  return list[list.length - 1]
}

export function randomMerchantName(used, rnd = Math.random) {
  for (let i = 0; i < 50; i++) {
    const name = rnd() < 0.4
      ? STANDALONE[Math.floor(rnd() * STANDALONE.length)]
      : `${PREFIXES[Math.floor(rnd() * PREFIXES.length)]} ${SUFFIXES[Math.floor(rnd() * SUFFIXES.length)]}`
    if (!used.has(name)) {
      used.add(name)
      return name
    }
  }
  const fallback = `Frachter ${used.size + 1}`
  used.add(fallback)
  return fallback
}

export function randomEscortName(used, rnd = Math.random) {
  const free = ESCORT_NAMES.filter((n) => !used.has(n))
  const name = free.length ? free[Math.floor(rnd() * free.length)] : `Geleitschiff ${used.size + 1}`
  used.add(name)
  return name
}
