import { defineStore } from 'pinia'
import { gridLabel } from '../utils/marineGrid.js'
import { DEPTH, freshTubesForBoat, getBoatSpec, getRealism, ordersFor, orderKnots, translateOrder } from '../engine/uboatSpecs.js'
import { fireTorpedo, floodTube, freshTdcSources, updateTdc } from '../engine/TorpedoSystem.js'
import { diveDelayForGun, fireDeckGun, freshDeckGun, GUN, manGun, unmanGun } from '../engine/DeckGun.js'
import { evaluateCampaignProgress, freshCrew, freshSubsystems, rankForBrt } from '../engine/CrewSystem.js'
import { callWolfpack } from '../engine/WolfpackSystem.js'
import { createTutorialScenario, freshTutorialState, syncTutorialProgress, TUTORIAL_STEPS } from '../engine/tutorial.js'
import { PORTS } from '../data/ports.js'
import { isLand, nearestSeaPoint } from '../data/coastline.js'
import { bearingDeg, distanceNm, movePosition } from '../utils/geo.js'
import { api } from '../services/api.js'

const SAVE_KEY = 'eiserner-atlantik:save:v1'
const PORT_RADIUS_NM = 12 // so nah muss das Boot an einem Stützpunkt sein, um einzulaufen
const REFIT_DAYS = 21 // Werftliegezeit zwischen zwei Feindfahrten

function freshTubes(boatType = 'VIIC') {
  return freshTubesForBoat(boatType)
}

export function freshPatrolStats() {
  return {
    torpedoesFired: 0,
    torpedoHits: 0,
    torpedoDuds: 0,
    shellsFired: 0,
    shellHits: 0,
    hullDamageTaken: 0,
    depthChargesSurvived: 0,
    subsystemHits: 0,
  }
}

export const TIME_SCALES = [0, 1, 10, 60, 500, 2000]

export const useGameStore = defineStore('game', {
  state: () => ({
    campaign: {
      patrolNumber: 1,
      captainName: 'KptLt. Remo',
      boatName: 'U-604',
      boatType: 'VIIC', // 'VIIB' | 'VIIC' | 'IXB'
      realism: 'standard', // 'einsteiger' | 'standard' | 'realistisch'
      rankId: 'oltzs',
      rankTitle: 'Oberleutnant zur See',
      decorations: [],
      patrolStats: freshPatrolStats(),
      homePort: { name: 'Lorient', lat: 47.74, lon: -3.37 },
      totalSunkBRT: 0,
      worldTimeMs: Date.parse('1941-09-12T04:00:00Z'),
      startTimeMs: Date.parse('1941-09-12T04:00:00Z'),
      timeScale: 1,
      gameOver: null, // { reason }
    },
    weather: {
      windDirection: 240,
      windSpeedKnots: 16,
      fogDensity: 0.15,
      waveHeightMeters: 2.2,
      cloudCover: 0.48,
      rainIntensity: 0,
      frontPhase: 'overcast',
      frontLabel: 'Bedeckt',
    },
    uboat: {
      lat: 51.2,
      lon: -14.5,
      heading: 285,
      targetHeading: 285,
      speedKnots: 10,
      targetSpeedKnots: 10, // PRD: 12 kn – an Telegraf "Halbe Fahrt" angeglichen
      telegraph: 'halb',
      depthMeters: 0,
      targetDepthMeters: 0,
      diveMode: 'normal', // normal | alarm | surface
      periscopeRaised: false,
      dieselPercent: 92.4,
      batteryPercent: 100.0,
      hullIntegrity: 100,
      floodingRate: 0,
      crew: freshCrew(),
      subsystems: freshSubsystems(),
      repairTarget: null,
      waypoints: [], // [{ lat, lon }]
      waypointArrival: 'pause', // 'pause' | 'stop' | 'continue'
      track: [], // gefahrene Kurslinie [{ lat, lon }]
      lastTrackMs: Number.MIN_SAFE_INTEGER, // Spielzeit 1941 ist negativ (vor 1970) – 0 läge in der Zukunft
      // status: loaded (nicht bewässert) | flooding | ready | empty | reloading
      tubes: freshTubes(),
      reserveTorpedoes: 9,
      deckGun: freshDeckGun(), // 8,8 cm SK C/35
      diveDelayUntilMs: null, // Tauchen wartet, bis die Geschützbedienung eingestiegen ist
      tdc: {
        selectedTube: 1,
        targetShipId: null,
        targetName: null,
        targetBearing: 0,
        targetCourse: 90,
        targetSpeedKnots: 9,
        targetRangeMeters: 1800,
        calculatedGyroAngle: 0,
        sources: freshTdcSources(),
        stale: false,
        staleReason: null,
        trackedCourseRef: null,
        trackedSpeedRef: null,
        salvoCount: 1,
        salvoSpreadDeg: 2,
        // Koppelrechnung: Zielort zum Eingabezeitpunkt, von dort mit Kurs/Fahrt fortgeschrieben
        hasData: false,
        anchorLat: 0,
        anchorLon: 0,
        inputTimeMs: 0,
        solution: null, // { valid, quality, reason, aob, gyroAngle, aimBearing, runTimeSeconds, runDistanceMeters, maxRangeMeters }
      },
    },
    entities: [], // Aktive Schiffe (Konvois, Eskorten, Einzelfahrer) & laufende Torpedos
    contacts: [], // Sensor-Kontakte: { entityId, source, lat, lon, course, speed, bearing, firstMs, lastMs, lost }
    hydrophoneBearings: [], // Gespeicherte Horchpeilungen auf der Karte: { id, lat, lon, bearing, timeMs, label }
    hydrophoneIds: { next: 1, byId: {} }, // Stabile H01/H02-Kennungen im Horchraum
    radioLog: [], // BdU-Befehle & eigene Statusberichte
    sunkLog: [], // Versenkte Schiffe: { id, name, type, brt, timestamp, grid }
    logbook: [], // Kriegstagebuch: { id, timeMs, text, level }
    optics: {
      bridgeYaw: 0, // Blickrichtung relativ zum Bug (°)
      periscopeYaw: 0,
      hydrophoneYaw: 0, // GHG-Horchrichtung relativ zum Bug (°) – bleibt über Stationswechsel erhalten
      periscopeZoom: 'low', // low = 1,5x | high = 6x
      periscopeExtension: 0.7, // 0 … 1 (Sehrohr-Höhenregler)
      binoculars: false,
      stadimeter: false,
      stadimeterAngle: 0.5, // gemessene Winkelhöhe (°)
      stadimeterMast: 30, // angenommene Masthöhe (m)
      gunMode: false, // F2 zeigt das Geschützvisier statt der Brücke
      gunYaw: 0,
    },
    environment: {
      sunElevation: 0,
      dayPhase: null, // wird beim ersten Sensor-Tick gesetzt
      ownVisualRangeNm: 0, // so weit sieht der eigene Ausguck
      exposureRangeNm: 0, // aus dieser Entfernung wird das Boot gesichtet
      hydrophoneActive: false,
      waterDepthMeters: 2000, // Atlas-Echolot: Wassertiefe (m)
      underKeelMeters: 1995, // Wasser unter dem Kiel (m)
      shallowWarning: 'none', // none | warn | danger
    },
    director: {
      nextId: 1,
      nextConvoyMs: 0,
      nextIndependentMs: 0,
      nextWeatherMs: 0,
      convoyNumbers: { HX: 148, SC: 42, ON: 15, OG: 73, HG: 72 },
      pendingRadio: [], // geplante Funksprüche { atMs, type }
      lastTransmission: null, // eigener Funkspruch { lat, lon, timeMs } – Funkpeilung durch Geleitboote
      lastDcLogMs: Number.MIN_SAFE_INTEGER,
      combat: false,
      initialized: false,
    },
    ui: {
      station: 'map',
      alarm: 'none', // none | contact | alarm
      unreadRadio: 0,
      audioEnabled: true,
      redLight: false, // Gefechts-/Nachtbeleuchtung (Rotlicht in der Zentrale)
      recordPlaying: false, // Bordgrammophon läuft (hebt Moral der Besatzung)
      backend: 'unknown', // unknown | online | offline
      mapFocus: null, // { lat, lon } -> Karte zentriert darauf
      shake: null, // { at, strength } – Erschütterung durch Wasserbomben
    },
    tutorial: freshTutorialState(),
  }),

  getters: {
    gridLabel: (s) => gridLabel(s.uboat.lat, s.uboat.lon),
    isSubmerged: (s) => s.uboat.depthMeters > DEPTH.surfaceMax,
    telegraphOptions: (s) => ordersFor(s.uboat.depthMeters > DEPTH.surfaceMax || s.uboat.targetDepthMeters > 0, s.campaign.boatType),
    activeContacts: (s) => s.contacts.filter((c) => !c.lost),
    /** Nächster eigener Stützpunkt in Einlaufweite (aufgetaucht), sonst null. */
    nearbyBase: (s) => {
      if (s.uboat.depthMeters > DEPTH.surfaceMax) return null
      return PORTS.filter((p) => p.base).find((p) => distanceNm(s.uboat.lat, s.uboat.lon, p.lat, p.lon) <= PORT_RADIUS_NM) ?? null
    },
    patrolSunk: (s) => s.sunkLog.filter((x) => (x.patrol ?? 1) === s.campaign.patrolNumber),
    visibleMarkers: (s) => s.radioLog.filter((m) => m.marker && m.markerVisible && m.decrypted),
  },

  actions: {
    // --- Zeit & Stationen -------------------------------------------------
    setTimeScale(scale) {
      if (this.campaign.gameOver) return
      this.campaign.timeScale = scale
    },
    setStation(station) {
      this.ui.station = station
      if (station === 'radio') this.ui.unreadRadio = 0
    },
    focusMap(lat, lon) {
      this.ui.mapFocus = { lat, lon, at: Date.now() }
      this.setStation('map')
    },

    // --- Logbuch ----------------------------------------------------------
    nextId(prefix = 'e') {
      return `${prefix}${this.director.nextId++}`
    },
    addLog(text, level = 'info') {
      this.logbook.unshift({ id: this.nextId('l'), timeMs: this.campaign.worldTimeMs, text, level })
      if (this.logbook.length > 300) this.logbook.length = 300
    },

    // --- Maschine & Ruder -------------------------------------------------
    setTelegraph(key) {
      const submerged = this.uboat.depthMeters > DEPTH.surfaceMax || this.uboat.targetDepthMeters > 0
      const order = translateOrder(key, submerged)
      this.uboat.telegraph = order
      this.uboat.targetSpeedKnots = orderKnots(order, submerged, this.campaign.boatType)
    },
    /** Telegraf nach Tiefenwechsel auf die passende Maschine umstellen. */
    syncTelegraph() {
      const submerged = this.uboat.depthMeters > DEPTH.surfaceMax || this.uboat.targetDepthMeters > 0
      const order = translateOrder(this.uboat.telegraph, submerged)
      this.uboat.telegraph = order
      this.uboat.targetSpeedKnots = orderKnots(order, submerged, this.campaign.boatType)
    },
    setHeading(deg) {
      this.uboat.waypoints = []
      this.uboat.targetHeading = ((deg % 360) + 360) % 360
    },
    addWaypoint(lat, lon) {
      this.uboat.waypoints.push({ lat, lon })
    },
    removeLastWaypoint() {
      this.uboat.waypoints.pop()
    },
    clearWaypoints() {
      this.uboat.waypoints = []
    },
    setWaypointArrival(mode) {
      if (['pause', 'stop', 'continue'].includes(mode)) this.uboat.waypointArrival = mode
    },
    /** Plant eine sichere Seeroute zurück zum eigenen Stützpunkt. */
    plotCourseHome() {
      const home = this.campaign.homePort
      if (!home) return false
      const seaGoal = isLand(home.lat, home.lon) ? nearestSeaPoint(home.lat, home.lon) : { lat: home.lat, lon: home.lon }
      const legClear = (a, b) => {
        const dist = distanceNm(a.lat, a.lon, b.lat, b.lon)
        const steps = Math.max(2, Math.ceil(dist / 6))
        const brg = bearingDeg(a.lat, a.lon, b.lat, b.lon)
        for (let i = 1; i < steps; i++) {
          const p = movePosition(a.lat, a.lon, brg, (dist * i) / steps)
          if (isLand(p.lat, p.lon)) return false
        }
        return true
      }
      const start = { lat: this.uboat.lat, lon: this.uboat.lon }
      let route = []
      if (!legClear(start, seaGoal)) {
        // Kurze BFS-Pfadsuche über Tiefsee-Knoten (West-Irland, Biskaya, Nordkanal, Norwegische See)
        const pivots = [
          { lat: 49.4, lon: -10.5 },
          { lat: 47.4, lon: -6.0 },
          { lat: 57.5, lon: -10.5 },
          { lat: 60.5, lon: 1.5 },
        ].filter((p) => !isLand(p.lat, p.lon))
        const queue = [[start, []]]
        const visited = new Set()
        let found = null
        while (queue.length && !found) {
          const [cur, path] = queue.shift()
          if (path.length > 0 && legClear(cur, seaGoal)) {
            found = path
            break
          }
          if (path.length >= 3) continue
          for (let i = 0; i < pivots.length; i++) {
            if (visited.has(i)) continue
            if (legClear(cur, pivots[i])) {
              visited.add(i)
              queue.push([pivots[i], [...path, pivots[i]]])
            }
          }
        }
        if (found) route = found
      }
      route.push(seaGoal)
      this.uboat.waypoints = route
      this.addLog(`Heimkurs auf ${home.name} abgesetzt (${route.length} Wegpunkt${route.length > 1 ? 'e' : ''}).`)
      return true
    },
    /** Speichert eine Horchpeilung mit Zeitstempel als Linie auf der Seekarte. */
    addHydrophoneBearing(bearing, label = 'Horchpeilung') {
      const entry = {
        id: this.nextId('hb'),
        lat: this.uboat.lat,
        lon: this.uboat.lon,
        bearing: ((bearing % 360) + 360) % 360,
        timeMs: this.campaign.worldTimeMs,
        label,
      }
      this.hydrophoneBearings.unshift(entry)
      if (this.hydrophoneBearings.length > 12) this.hydrophoneBearings.length = 12
      return entry
    },
    clearHydrophoneBearings() {
      this.hydrophoneBearings = []
    },
    /** Befehl „Horchfahrt“: auf 30 m gehen und Schleichfahrt (≤ 5 kn) für das GHG einlegen. */
    orderListeningMode() {
      if (this.uboat.depthMeters < 20 || this.uboat.targetDepthMeters < 20) {
        this.orderDepth(30)
      }
      this.setTelegraph('schleich')
      this.addLog('Horchfahrt befohlen: Tiefe 30 m, Schleichfahrt (2,5 kn).')
      if (this.uboat.depthMeters <= DEPTH.surfaceMax) {
        this.$audio?.voice?.('periscope_depth', { priority: 1 })
      }
    },

    // --- Tiefe ------------------------------------------------------------
    orderDepth(meters, mode = 'normal') {
      const depth = Math.max(0, Math.min(DEPTH.max, meters))
      if (depth > DEPTH.periscopeMax) this.uboat.periscopeRaised = false
      if (depth > 0) {
        const delay = diveDelayForGun(this)
        if (delay) this.uboat.diveDelayUntilMs = this.campaign.worldTimeMs + delay
      }
      this.uboat.targetDepthMeters = depth
      this.uboat.diveMode = depth === 0 ? 'surface' : mode
      this.syncTelegraph()
    },
    alarmDive() {
      this.ui.alarm = 'alarm'
      this.orderDepth(DEPTH.alarm, 'alarm')
      this.addLog('ALAAARM! Fluten – Boot geht auf 40 m.', 'alarm')
      this.$audio?.alarm()
      this.$audio?.voice?.('alarm_dive', { priority: 2 })
    },
    periscopeDepth() {
      this.orderDepth(DEPTH.periscope)
      this.addLog('Auf Sehrohrtiefe gehen (12 m).')
      this.$audio?.voice?.('periscope_depth', { priority: 1 })
    },
    surface() {
      this.orderDepth(0)
      this.uboat.periscopeRaised = false
      this.ui.alarm = 'none'
      this.addLog('Auftauchen! Anblasen.')
      this.$audio?.voice?.('surface', { priority: 1 })
    },
    togglePeriscope() {
      const d = this.uboat.depthMeters
      if (!this.uboat.periscopeRaised && (d < DEPTH.periscopeMin || d > DEPTH.periscopeMax)) {
        this.addLog('Sehrohr nur auf Sehrohrtiefe (9–14 m) ausfahrbar.', 'warn')
        return false
      }
      this.uboat.periscopeRaised = !this.uboat.periscopeRaised
      if (this.uboat.periscopeRaised) this.$audio?.voice?.('periscope_up', { priority: 0 })
      return true
    },
    fireTorpedo(opts) {
      return fireTorpedo(this, opts)
    },
    floodTube(id) {
      return floodTube(this, id)
    },
    floodAllTubes() {
      this.uboat.tubes.forEach((t) => floodTube(this, t.id))
    },
    selectTube(id) {
      this.uboat.tdc.selectedTube = id
      updateTdc(this)
    },
    setSalvo(count, spreadDeg) {
      if (count != null) this.uboat.tdc.salvoCount = Math.max(1, Math.min(4, Math.round(count)))
      if (spreadDeg != null) this.uboat.tdc.salvoSpreadDeg = Math.max(0.5, Math.min(6, Number(spreadDeg)))
      updateTdc(this)
    },
    manDeckGun() {
      return manGun(this)
    },
    unmanDeckGun() {
      unmanGun(this, 'Geschützbedienung einsteigen.')
    },
    fireDeckGun() {
      return fireDeckGun(this)
    },
    setGunRange(meters) {
      this.uboat.deckGun.rangeSetting = Math.round(Math.min(GUN.maxRange, Math.max(GUN.minRange, meters)) / 25) * 25
    },
    setTubeDepth(id, depth) {
      const t = this.uboat.tubes.find((x) => x.id === id)
      if (t) t.depth = Math.max(2, Math.min(10, Math.round(depth)))
    },

    // --- Funkraum ---------------------------------------------------------
    receiveRadio(msg) {
      this.radioLog.unshift({
        id: this.nextId('r'),
        timeMs: this.campaign.worldTimeMs,
        decrypted: false,
        markerVisible: false,
        ...msg,
      })
      if (this.ui.station !== 'radio') this.ui.unreadRadio++
      // Eingehende BdU-Meldungen drosseln hohen Zeitraffer auf 1x, damit keine Konvoi-Meldung überfahren wird
      if (msg.kind !== 'own' && this.campaign.timeScale > 1) {
        this.campaign.timeScale = 1
      }
      this.$audio?.morse()
      if (msg.kind !== 'own') this.$audio?.voice?.('radio_incoming', { priority: 1, delayMs: 650 })
    },
    decryptMessage(id) {
      const m = this.radioLog.find((x) => x.id === id)
      if (m) m.decrypted = true
    },
    toggleMarker(id, visible) {
      const m = this.radioLog.find((x) => x.id === id)
      if (m?.marker) m.markerVisible = visible ?? !m.markerVisible
    },

    // --- Spielstand -------------------------------------------------------
    snapshot() {
      const snap = JSON.parse(JSON.stringify(this.$state))
      snap.ui = { ...snap.ui, mapFocus: null, shake: null, backend: 'unknown' }
      return snap
    },
    applyState(state) {
      const audioEnabled = this.ui.audioEnabled
      const redLight = this.ui.redLight
      const backend = this.ui.backend
      this.$reset()
      this.$patch(state)
      // Ältere Spielstände (vor M3) ohne Rohrstatus nachrüsten
      for (const t of this.uboat.tubes) if (!t.status) t.status = t.loaded ? 'loaded' : 'empty'
      this.uboat.deckGun ??= freshDeckGun()
      this.uboat.waypointArrival ??= 'pause'
      this.uboat.tdc.sources ??= freshTdcSources()
      if (this.uboat.tdc.targetShipId === undefined) this.uboat.tdc.targetShipId = null
      if (this.uboat.tdc.targetName === undefined) this.uboat.tdc.targetName = null
      if (this.uboat.tdc.stale === undefined) this.uboat.tdc.stale = false
      if (this.uboat.tdc.staleReason === undefined) this.uboat.tdc.staleReason = null
      if (this.uboat.tdc.trackedCourseRef === undefined) this.uboat.tdc.trackedCourseRef = null
      if (this.uboat.tdc.trackedSpeedRef === undefined) this.uboat.tdc.trackedSpeedRef = null
      this.uboat.tdc.salvoCount ??= 1
      this.uboat.tdc.salvoSpreadDeg ??= 2
      this.optics.hydrophoneYaw ??= 0
      this.hydrophoneBearings ??= []
      this.hydrophoneIds ??= { next: 1, byId: {} }
      this.weather.cloudCover ??= 0.48
      this.weather.rainIntensity ??= 0
      this.weather.frontPhase ??= 'overcast'
      this.weather.frontLabel ??= 'Bedeckt'
      this.campaign.boatType ??= 'VIIC'
      this.campaign.realism ??= 'standard'
      const r = rankForBrt(this.campaign.totalSunkBRT ?? 0)
      this.campaign.rankId ??= r.id
      this.campaign.rankTitle ??= r.title
      this.campaign.decorations ??= []
      this.campaign.patrolStats = { ...freshPatrolStats(), ...(this.campaign.patrolStats ?? {}) }
      this.uboat.crew = { ...freshCrew(), ...(this.uboat.crew ?? {}) }
      this.uboat.subsystems = { ...freshSubsystems(), ...(this.uboat.subsystems ?? {}) }
      if (this.uboat.repairTarget === undefined) this.uboat.repairTarget = null
      this.tutorial = { ...freshTutorialState(), ...(this.tutorial ?? {}) }
      updateTdc(this)
      // Ältere Spielstände reparieren: Boot an Land ins nächste freie Wasser setzen
      if (isLand(this.uboat.lat, this.uboat.lon)) {
        const sea = nearestSeaPoint(this.uboat.lat, this.uboat.lon)
        this.uboat.lat = sea.lat
        this.uboat.lon = sea.lon
      }
      // Abgekoppelte Einzelfahrer aus älteren Spielständen wieder mit ihrem echten Schiff synchronisieren
      for (const e of this.entities) {
        if (e.kind === 'independent' && e.ships?.length === 1) {
          const s = e.ships[0]
          if (s.state && s.state !== 'formation' && s.lat != null) {
            e.lat = s.lat
            e.lon = s.lon
            e.course = s.course
            e.speed = s.speed
            const c = this.contacts.find((x) => x.entityId === e.id)
            if (c && c.source === 'visual') {
              c.lat = s.lat
              c.lon = s.lon
              c.course = s.course
              c.speed = s.speed
              c.state = s.state
            }
          }
        }
      }
      this.ui.audioEnabled = audioEnabled
      this.ui.redLight = redLight
      this.ui.backend = backend
      this.campaign.timeScale = 1
    },
    async checkBackend() {
      try {
        await api.health()
        this.ui.backend = 'online'
      } catch {
        this.ui.backend = 'offline'
      }
      return this.ui.backend === 'online'
    },
    /** Lokal sichern und – falls erreichbar – auf dem Server. */
    async saveGame() {
      const snap = this.snapshot()
      localStorage.setItem(SAVE_KEY, JSON.stringify({ savedAt: Date.now(), state: snap }))
      let remote = false
      if (this.ui.backend !== 'offline') {
        try {
          await api.saveGame({
            captainName: this.campaign.captainName,
            patrolNumber: this.campaign.patrolNumber,
            marineGrid: this.gridLabel.slice(0, 10),
            stateJson: snap,
          })
          remote = true
          this.ui.backend = 'online'
        } catch {
          this.ui.backend = 'offline'
        }
      }
      this.addLog(remote ? 'Spielstand gesichert (Server und lokal).' : 'Spielstand lokal gesichert.')
      return { remote }
    },
    hasSave() {
      return !!localStorage.getItem(SAVE_KEY)
    },
    loadGame() {
      const raw = localStorage.getItem(SAVE_KEY)
      if (!raw) return false
      this.applyState(JSON.parse(raw).state)
      this.addLog('Spielstand geladen.')
      return true
    },
    async loadRemoteGame(captainName) {
      const { stateJson } = await api.loadGame(captainName)
      this.applyState(stateJson)
      this.addLog('Spielstand vom Server geladen.')
      return true
    },

    // --- Feindfahrt beenden -------------------------------------------------
    /**
     * Einlaufen: Feindfahrt beim BdU (Server) verbuchen, Boot überholen, nächste Fahrt vorbereiten.
     * @returns {Promise<{ ships, brt, remote, result, error }>}
     */
    async endPatrol() {
      const base = this.nearbyBase
      if (!base) throw new Error('Kein Stützpunkt in Reichweite')
      const ships = this.patrolSunk.map((x) => ({ name: x.name, type: x.type, brt: x.brt, grid: x.grid }))
      const brt = ships.reduce((sum, x) => sum + x.brt, 0)
      let remote = false
      let result = null
      let error = null
      try {
        result = await api.completePatrol({ captainName: this.campaign.captainName, sunkShips: ships })
        remote = true
        this.ui.backend = 'online'
      } catch (err) {
        error = err.message
        this.ui.backend = 'offline'
      }
      const stats = { ...freshPatrolStats(), ...(this.campaign.patrolStats ?? {}) }
      const summary = {
        ships,
        brt,
        stats,
        hullRemaining: Math.round(this.uboat.hullIntegrity),
        remote,
        result,
        error,
        base: base.name,
        patrol: this.campaign.patrolNumber,
      }
      this.addLog(`${this.campaign.boatName} in ${base.name} eingelaufen. ${this.campaign.patrolNumber}. Feindfahrt beendet: ${ships.length} Schiffe, ${brt.toLocaleString('de-DE')} BRT.`)
      this.startNextPatrol(base)
      return summary
    },
    startNextPatrol(base) {
      const c = this.campaign
      c.patrolNumber++
      c.worldTimeMs += REFIT_DAYS * 86400000
      c.startTimeMs = c.worldTimeMs
      c.homePort = { name: base.name, lat: base.lat, lon: base.lon }
      c.patrolStats = freshPatrolStats()
      c.timeScale = 1
      const u = this.uboat
      const spec = getBoatSpec(c.boatType)
      const spawn = nearestSeaPoint(base.lat - 0.15, base.lon - 0.3)
      Object.assign(u, {
        lat: spawn.lat, lon: spawn.lon, heading: 260, targetHeading: 260,
        speedKnots: 0, targetSpeedKnots: 0, telegraph: 'stop', depthMeters: 0, targetDepthMeters: 0,
        periscopeRaised: false, dieselPercent: 100, batteryPercent: 100, hullIntegrity: 100, floodingRate: 0,
        subsystems: freshSubsystems(), repairTarget: null,
        waypoints: [], track: [], lastTrackMs: Number.MIN_SAFE_INTEGER,
        tubes: freshTubes(c.boatType), reserveTorpedoes: spec.reserveTorpedoes,
        deckGun: freshDeckGun(), diveDelayUntilMs: null,
      })
      // Besatzung erholt sich während der Werftliegezeit und behält ihre Erfahrung
      if (u.crew) {
        for (const d of Object.values(u.crew)) {
          d.injured = 0
          d.fatigue = 0
          d.morale = Math.max(d.morale, 90)
          d.watchMode = 'normal'
          d._healProgress = 0
        }
      }
      evaluateCampaignProgress(this)
      u.tdc.hasData = false
      u.tdc.targetShipId = null
      u.tdc.targetName = null
      u.tdc.sources = freshTdcSources()
      u.tdc.solution = null
      // Lage nach drei Wochen Werftzeit: neues Geleitzug-Lagebild, neuer Operationsbefehl
      this.entities = []
      this.contacts = []
      this.hydrophoneBearings = []
      this.hydrophoneIds = { next: 1, byId: {} }
      this.radioLog = []
      this.director.initialized = false
      this.director.lastTransmission = null
      this.ui.alarm = 'none'
      this.addLog(`${c.boatName} läuft zur ${c.patrolNumber}. Feindfahrt aus ${base.name} aus.`)
      this.$audio?.voice?.('new_patrol', { priority: 0 })
    },
    newGame({ boatType, realism } = {}) {
      const { audioEnabled, redLight, backend } = this.ui
      const nextBoat = boatType ?? this.campaign.boatType ?? 'VIIC'
      const nextRealism = realism ?? this.campaign.realism ?? 'standard'
      this.$reset()
      this.ui.audioEnabled = audioEnabled
      this.ui.redLight = redLight
      this.ui.backend = backend
      this.applyBoatType(nextBoat)
      this.campaign.realism = getRealism(nextRealism).id
      // Der AiDirector initialisiert Konvois & Befehle beim nächsten Tick.
    },
    applyBoatType(typeId) {
      const spec = getBoatSpec(typeId)
      this.campaign.boatType = spec.id
      this.campaign.boatName = spec.defaultNames[0]
      this.uboat.tubes = freshTubes(spec.id)
      this.uboat.reserveTorpedoes = spec.reserveTorpedoes
      this.uboat.tdc.selectedTube = 1
      this.syncTelegraph()
      updateTdc(this)
    },
    setRealism(id) {
      const r = getRealism(id)
      this.campaign.realism = r.id
      this.addLog(`Realismusgrad auf „${r.label}“ gestellt.`)
    },
    setWatchMode(deptId, mode) {
      const d = this.uboat.crew?.[deptId]
      if (!d || !['rest', 'normal', 'battle'].includes(mode)) return
      d.watchMode = mode
    },
    setRepairTarget(targetId) {
      this.uboat.repairTarget = targetId || null
      if (targetId === 'hull') this.addLog('Leckwehr: Druckkörper & Lenzpumpen priorisiert.')
      else if (targetId && this.uboat.subsystems?.[targetId]) {
        this.addLog(`Reparaturtrupp angesetzt auf: ${this.uboat.subsystems[targetId].name}.`)
      }
    },
    callWolfpack(convoyId = null) {
      return callWolfpack(this, convoyId)
    },
    startTutorial() {
      this.newGame()
      createTutorialScenario(this)
    },
    toggleTutorialGuide(enable) {
      const next = enable ?? !this.tutorial.active
      this.tutorial.active = next
      if (next) {
        this.tutorial.minimized = false
        if (this.tutorial.finished) {
          this.tutorial.stepIndex = 0
          this.tutorial.completed = []
          this.tutorial.finished = false
        }
        syncTutorialProgress(this)
      }
    },
    skipTutorialStep() {
      if (!this.tutorial.active || this.tutorial.finished) return
      const step = TUTORIAL_STEPS[this.tutorial.stepIndex]
      if (step && !this.tutorial.completed.includes(step.id)) this.tutorial.completed.push(step.id)
      this.tutorial.stepIndex++
      if (this.tutorial.stepIndex >= TUTORIAL_STEPS.length) {
        this.tutorial.finished = true
        this.addLog('Ausbildungsleitfaden abgeschlossen.', 'contact')
      }
    },
    dismissTutorial() {
      this.tutorial.active = false
    },
  },
})
