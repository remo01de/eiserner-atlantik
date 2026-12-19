// Kleiner Ereignisbus zwischen Simulation, 3D-Szene und Audio.
// Ereignisse: 'torpedoLaunch', 'explosion', 'dud', 'shipSunk'
const handlers = new Map()

export function on(type, fn) {
  if (!handlers.has(type)) handlers.set(type, new Set())
  handlers.get(type).add(fn)
  return () => handlers.get(type)?.delete(fn)
}

export function emit(type, payload) {
  handlers.get(type)?.forEach((fn) => fn(payload))
}
