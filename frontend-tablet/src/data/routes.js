// Historische Geleitzug-Routen (vereinfacht), vollständig im freien Wasser mit
// Sicherheitsabstand zu allen Küsten und Inseln (inkl. Nordkanal & Isle of Man).
// Punkte außerhalb des Kartenbereichs sind erlaubt: Geleitzüge laufen dort ein.

// Saubere Passage durch den Nordkanal (östlich Nordirlands, westlich Kintyres)
// und südlich der Isle of Man in die Liverpool Bay.
const NORTH_CHANNEL_IN = [
  [55.7, -7.3],
  [55.38, -6.05],
  [54.85, -5.45],
  [54.2, -5.2],
  [53.65, -4.4],
  [53.52, -3.55],
]
const NORTH_CHANNEL_OUT = [...NORTH_CHANNEL_IN].reverse()

export const CONVOY_ROUTES = [
  {
    prefix: 'HX', from: 'Halifax', to: 'Liverpool', speed: [8.5, 9.5], merchants: [10, 18], escorts: [3, 5],
    waypoints: [[44.0, -55.0], [47.5, -42.0], [53.0, -32.0], [58.0, -22.0], [57.5, -13.0], ...NORTH_CHANNEL_IN],
  },
  {
    prefix: 'SC', from: 'Sydney (N.S.)', to: 'Liverpool', speed: [6.5, 7.5], merchants: [12, 18], escorts: [2, 4],
    waypoints: [[45.5, -54.5], [46.5, -49.0], [51.0, -42.0], [57.0, -33.0], [61.0, -24.0], [59.0, -14.0], [56.2, -8.5], ...NORTH_CHANNEL_IN],
  },
  {
    prefix: 'ON', from: 'Liverpool', to: 'Halifax', speed: [8.0, 9.0], merchants: [8, 16], escorts: [3, 5],
    waypoints: [...NORTH_CHANNEL_OUT, [57.0, -14.0], [58.5, -24.0], [54.0, -34.0], [48.0, -43.0], [44.0, -56.0]],
  },
  {
    prefix: 'OG', from: 'Liverpool', to: 'Gibraltar', speed: [7.0, 8.0], merchants: [6, 12], escorts: [2, 4],
    waypoints: [...NORTH_CHANNEL_OUT, [55.0, -14.5], [50.0, -20.0], [44.0, -19.0], [38.0, -13.0], [36.0, -7.0]],
  },
  {
    prefix: 'HG', from: 'Gibraltar', to: 'Liverpool', speed: [7.0, 8.0], merchants: [6, 14], escorts: [2, 5],
    waypoints: [[36.0, -7.0], [38.0, -13.5], [44.0, -20.0], [50.0, -21.0], [55.0, -15.0], ...NORTH_CHANNEL_IN],
  },
]

// Einzelfahrer: schnelle Schiffe ohne Geleit, eigene Routen (frei von Cornwall, Island, Irland & Schottland).
export const INDEPENDENT_ROUTES = [
  [[43.0, -48.0], [49.0, -30.0], [51.2, -12.0], [49.7, -5.8]],
  [[49.7, -5.8], [49.0, -15.0], [45.0, -30.0], [42.0, -45.0]],
  [[63.7, -23.0], [61.0, -16.0], [58.0, -9.0], [55.8, -7.3]],
  [[55.8, -7.3], [59.5, -12.5], [63.2, -20.5], [63.7, -23.0]],
  [[40.0, -30.0], [46.0, -22.0], [52.0, -14.0], [55.7, -10.5], [55.8, -7.3]],
]
