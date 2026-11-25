// Historische Geleitzug-Routen (vereinfacht). Punkte außerhalb des Kartenbereichs
// sind erlaubt: Geleitzüge starten dort und laufen in das Operationsgebiet ein.

export const CONVOY_ROUTES = [
  {
    prefix: 'HX', from: 'Halifax', to: 'Liverpool', speed: [8.5, 9.5], merchants: [10, 18], escorts: [3, 5],
    waypoints: [[44.0, -55.0], [47.5, -42.0], [53.0, -32.0], [58.0, -22.0], [57.5, -13.0], [55.6, -7.2], [54.2, -5.0], [53.45, -3.4]],
  },
  {
    prefix: 'SC', from: 'Sydney (N.S.)', to: 'Liverpool', speed: [6.5, 7.5], merchants: [12, 18], escorts: [2, 4],
    waypoints: [[46.0, -55.0], [51.0, -42.0], [57.0, -33.0], [61.0, -24.0], [59.0, -14.0], [56.0, -8.0], [54.2, -5.0], [53.45, -3.4]],
  },
  {
    prefix: 'ON', from: 'Liverpool', to: 'Halifax', speed: [8.0, 9.0], merchants: [8, 16], escorts: [3, 5],
    waypoints: [[53.45, -3.4], [54.2, -5.0], [55.7, -7.5], [57.0, -14.0], [58.5, -24.0], [54.0, -34.0], [48.0, -43.0], [44.0, -56.0]],
  },
  {
    prefix: 'OG', from: 'Liverpool', to: 'Gibraltar', speed: [7.0, 8.0], merchants: [6, 12], escorts: [2, 4],
    waypoints: [[53.45, -3.4], [54.2, -5.0], [55.5, -7.8], [55.0, -14.5], [50.0, -20.0], [44.0, -19.0], [38.0, -13.0], [36.0, -6.0]],
  },
  {
    prefix: 'HG', from: 'Gibraltar', to: 'Liverpool', speed: [7.0, 8.0], merchants: [6, 14], escorts: [2, 5],
    waypoints: [[36.0, -6.0], [38.0, -13.5], [44.0, -20.0], [50.0, -21.0], [55.0, -15.0], [55.6, -7.5], [54.2, -5.0], [53.45, -3.4]],
  },
]

// Einzelfahrer: schnelle Schiffe ohne Geleit, eigene Routen.
export const INDEPENDENT_ROUTES = [
  [[43.0, -48.0], [49.0, -30.0], [51.5, -12.0], [50.2, -5.5]],
  [[50.2, -5.5], [49.0, -15.0], [45.0, -30.0], [42.0, -45.0]],
  [[64.0, -22.5], [61.0, -16.0], [58.0, -8.5], [55.6, -6.0]],
  [[55.6, -6.0], [60.0, -12.0], [63.5, -20.0], [64.1, -22.0]],
  [[40.0, -30.0], [46.0, -22.0], [52.0, -14.0], [55.5, -7.0]],
]
