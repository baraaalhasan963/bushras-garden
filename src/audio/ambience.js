// Garden ambience: a soft wind bed under two recorded loops (day birds, night crickets).
// The day and night layers crossfade with the time of day. Created only after a user gesture, as browsers require.
let ctx = null, master = null, timers = [], dayBus = null, nightBus = null
const loaded = {}                 // name -> decoded AudioBuffer
const SOURCES = { day: 'day-birds.ogg', night: 'night-crickets.ogg' }
let nightMix = 0
let lastT = -1, textDone = false, nextPing = 15.4

function noiseBuffer(c, seconds = 3) {
  const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate)
  const d = b.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    last = (last + 0.02 * w) / 1.02 // brown-ish noise
    d[i] = last * 3.5
  }
  return b
}
function loopNoise(c, buf) {
  const s = c.createBufferSource()
  s.buffer = buf
  s.loop = true
  s.start(0, Math.random() * 2)
  return s
}
function lfo(c, freq, depth, target, offset = 0) {
  const o = c.createOscillator(), g = c.createGain()
  o.frequency.value = freq
  g.gain.value = depth
  o.connect(g).connect(target)
  o.start(c.currentTime + offset)
}

/** plays a buffer forever, crossfading the end into the start so the loop point is not heard */
function looped(c, buf, dest) {
  const dur = buf.duration, X = Math.min(1.5, dur * 0.2)
  let at = c.currentTime + 0.05
  const schedule = () => {
    if (at < c.currentTime) at = c.currentTime + 0.05
    while (at < c.currentTime + dur) {
      const s = c.createBufferSource(), g = c.createGain()
      s.buffer = buf
      g.gain.setValueAtTime(0, at)
      g.gain.linearRampToValueAtTime(1, at + X)
      g.gain.setValueAtTime(1, at + dur - X)
      g.gain.linearRampToValueAtTime(0, at + dur)
      s.connect(g).connect(dest)
      s.start(at); s.stop(at + dur)
      at += dur - X
    }
  }
  schedule()
  timers.push(setInterval(schedule, 10000))
}

function applyMix() {
  if (!ctx || !dayBus) return
  const t = ctx.currentTime
  dayBus.gain.setTargetAtTime(1 - nightMix, t, 0.4)
  nightBus.gain.setTargetAtTime(nightMix, t, 0.4)
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)()
  master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)
  dayBus = ctx.createGain(); dayBus.gain.value = 1 - nightMix; dayBus.connect(master)
  nightBus = ctx.createGain(); nightBus.gain.value = nightMix; nightBus.connect(master)
  const nb = noiseBuffer(ctx)

  // wind: low-passed noise whose brightness and loudness breathe slowly
  const wind = loopNoise(ctx, nb), wf = ctx.createBiquadFilter(), wg = ctx.createGain()
  wf.type = 'lowpass'; wf.frequency.value = 420; wg.gain.value = 0.16
  wind.connect(wf).connect(wg).connect(master)
  lfo(ctx, 0.06, 260, wf.frequency); lfo(ctx, 0.045, 0.09, wg.gain, 1.3)

  // leaves rustling: a light, high, breathy layer
  const rust = loopNoise(ctx, nb), hp = ctx.createBiquadFilter(), rg = ctx.createGain()
  hp.type = 'highpass'; hp.frequency.value = 2600; rg.gain.value = 0.025
  rust.connect(hp).connect(rg).connect(master)
  lfo(ctx, 0.09, 0.02, rg.gain, 0.6)

  // recorded layers: daytime birds and breeze, nighttime crickets
  for (const key of Object.keys(SOURCES)) {
    const dest = key === 'day' ? dayBus : nightBus
    if (loaded[key]) { looped(ctx, loaded[key], dest); continue }
    const url = import.meta.env.BASE_URL + 'audio/' + SOURCES[key]
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        if (!ctx) return
        loaded[key] = buf
        looped(ctx, buf, dest)
      })
      .catch((err) => console.warn('[ambience] could not load', url, err))
  }
}

/** one soft bell note: sine plus a quiet octave partial, quick attack and a long fade */
function bell(freq, when, dur, vol, pan) {
  const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(master)
  for (const [mult, level] of [[1, 1], [2.01, 0.22], [3.02, 0.07]]) {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'sine'; o.frequency.value = freq * mult
    g.gain.setValueAtTime(0.0001, when)
    g.gain.exponentialRampToValueAtTime(vol * level, when + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur)
    o.connect(g).connect(p); o.start(when); o.stop(when + dur + 0.05)
  }
}

/** shimmer for the fireflies writing the words: a slow rising arpeggio */
function textChime() {
  const t = ctx.currentTime + 0.05
  ;[523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
    bell(f, t + i * 0.13, 2.4, 0.055, -0.5 + i * 0.2)
    bell(f * 2, t + i * 0.13 + 0.02, 1.4, 0.016, 0.5 - i * 0.2)
  })
}

/** a light twinkle each time a heart lifts off */
function heartPing() {
  const scale = [1318.5, 1567.98, 1760, 2093, 2637.02]
  const f = scale[Math.floor(Math.random() * scale.length)]
  const t = ctx.currentTime + 0.05
  bell(f, t, 0.9, 0.03, Math.random() * 1.6 - 0.8)
  bell(f * 1.5, t + 0.04, 0.5, 0.012, Math.random() * 1.6 - 0.8)
}

/** reel sound effects, driven by reel time: the words appear, then hearts keep rising */
export function reelSfx(t) {
  if (t < lastT) { textDone = false; nextPing = 15.4 }   // time went back (seek / preview)
  lastT = t
  if (!ctx || ctx.state !== 'running' || master.gain.value < 0.05) return
  if (!textDone && t >= 15.2) { textDone = true; textChime() }
  if (t >= nextPing && t >= 15.4) {
    heartPing()
    nextPing = t < 18.2 ? t + 0.38 : t + 0.7 + Math.random() * 1.1
  }
}

/** 0 = day (birds and breeze), 1 = night (crickets). The two layers crossfade. */
export function setNightMix(v) {
  const m = Math.min(1, Math.max(0, v))
  if (Math.abs(m - nightMix) < 0.01) return
  nightMix = m
  applyMix()
}

export function setAmbience(on) {
  if (on && !ctx) build()
  if (!ctx) return
  if (on) ctx.resume()
  const t = ctx.currentTime
  master.gain.cancelScheduledValues(t)
  master.gain.setValueAtTime(master.gain.value, t)
  master.gain.linearRampToValueAtTime(on ? 0.9 : 0, t + 1.5)
}

/** true while the browser is still waiting for a click before it lets the sound play */
export function ambienceBlocked() {
  return !!ctx && ctx.state !== 'running'
}

/** reel mode: the film plays by itself, so start the sound now and resume it on the first click or key */
export function startReelAmbience() {
  setAmbience(true)
  if (!ctx || ctx.state === 'running') return
  const kick = () => {
    ctx?.resume()
    if (!ambienceBlocked()) remove()
  }
  const remove = () => {
    window.removeEventListener('pointerdown', kick)
    window.removeEventListener('keydown', kick)
    window.removeEventListener('touchstart', kick)
    ctx?.removeEventListener('statechange', kick)
  }
  window.addEventListener('pointerdown', kick)
  window.addEventListener('keydown', kick)
  window.addEventListener('touchstart', kick)
  ctx.addEventListener('statechange', kick)
}
