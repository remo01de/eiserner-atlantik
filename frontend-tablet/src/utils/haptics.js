/**
 * Dezentes haptisches Feedback auf Tablets mit Vibrations-API (Android-Tablets).
 * Auf Geräten ohne Unterstützung (z. B. iPadOS) ein sicherer No-Op.
 */
export function haptic(pattern = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {
    // ignorieren
  }
}

export const HAPTIC = {
  tap: () => haptic(8),
  detent: () => haptic(14),
  action: () => haptic([16, 24, 16]),
  alarm: () => haptic([40, 30, 40]),
  fire: () => haptic([25, 20, 60]),
}
