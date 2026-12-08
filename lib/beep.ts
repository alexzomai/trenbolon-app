/**
 * End-of-rest alarm via the Web Audio API.
 *
 * No audio file is fetched; the tone is synthesised. The alarm is the chime
 * described in `chime.ts`, repeated until `stopAlarm()` is called, so it is
 * hard to miss mid-set.
 *
 * Browsers only allow an AudioContext to start from a user gesture, so
 * `unlockAudio()` is called from the click handlers that can lead to a rest
 * ending, and the context is reused afterwards. Every entry point is guarded:
 * on a browser without Web Audio, or when the context refuses to resume, the
 * app carries on silently.
 *
 * Cancellation is generation-based: `stopAlarm()` bumps the generation, which
 * invalidates the pending repeat timer and any `resume()` continuation, so a
 * context that only becomes runnable after the stop can never start the alarm
 * late.
 */

import {
  CHIME_ATTACK_SECONDS,
  CHIME_ALARM_SECONDS,
  CHIME_CYCLE_SECONDS,
  CHIME_FLOOR,
  CHIME_NOTES,
  CHIME_NOTE_SECONDS,
  CHIME_PARTIALS,
} from "./chime"

type AudioContextConstructor = new () => AudioContext

let context: AudioContext | null = null

/** Bumped by every start and stop; stale callbacks compare against it and bail. */
let generation = 0
let repeatTimer: number | null = null
/** Every node still in flight, so a stop can release the whole graph. */
const liveVoices = new Set<{ oscillator: OscillatorNode; envelope: GainNode }>()

const CYCLE_MS = Math.round(CHIME_CYCLE_SECONDS * 1000)
/** How many phrases fit into the whole signal. */
const PHRASES = Math.floor(CHIME_ALARM_SECONDS / CHIME_CYCLE_SECONDS)

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null
  const candidate =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor })
      .webkitAudioContext
  return candidate ?? null
}

export function isAudioSupported(): boolean {
  return getAudioContextConstructor() !== null
}

/**
 * Create (or resume) the shared AudioContext. Safe to call on every user
 * gesture; after the first success it is a cheap no-op.
 */
export function unlockAudio(): void {
  try {
    const Ctor = getAudioContextConstructor()
    if (!Ctor) return
    context ??= new Ctor()
    if (context.state === "suspended") {
      void context.resume().catch(() => undefined)
    }
  } catch {
    context = null
  }
}

/** Schedule one phrase of the chime. Caller has already checked the generation. */
function playBurst(ctx: AudioContext): void {
  const now = ctx.currentTime

  for (const { frequency, offset } of CHIME_NOTES) {
    for (const { ratio, gain } of CHIME_PARTIALS) {
      const start = now + offset
      const oscillator = ctx.createOscillator()
      oscillator.type = "sine"
      oscillator.frequency.setValueAtTime(frequency * ratio, start)

      // Struck, then left to ring out: a quick rise and a long exponential
      // fall. Both edges are ramped, since an abrupt one is audible as a click.
      const envelope = ctx.createGain()
      envelope.gain.setValueAtTime(CHIME_FLOOR, start)
      envelope.gain.exponentialRampToValueAtTime(gain, start + CHIME_ATTACK_SECONDS)
      envelope.gain.exponentialRampToValueAtTime(CHIME_FLOOR, start + CHIME_NOTE_SECONDS)

      oscillator.connect(envelope)
      envelope.connect(ctx.destination)

      const voice = { oscillator, envelope }
      liveVoices.add(voice)
      oscillator.onended = () => {
        liveVoices.delete(voice)
        try {
          oscillator.disconnect()
          envelope.disconnect()
        } catch {
          // Already torn down by stopAlarm; nothing left to release.
        }
      }

      oscillator.start(start)
      oscillator.stop(start + CHIME_NOTE_SECONDS + 0.02)
    }
  }
}

function runCycle(ctx: AudioContext, ownGeneration: number, phrasesLeft = PHRASES): boolean {
  if (ownGeneration !== generation) return false
  try {
    playBurst(ctx)
  } catch {
    stopAlarm()
    return false
  }
  // The signal is short on purpose: it ends by itself after its last phrase.
  if (phrasesLeft <= 1) return true
  repeatTimer = window.setTimeout(() => {
    repeatTimer = null
    runCycle(ctx, ownGeneration, phrasesLeft - 1)
  }, CYCLE_MS)
  return true
}

/**
 * Start the end-of-rest alarm, which ends by itself after CHIME_ALARM_SECONDS. Any alarm already sounding is stopped
 * first, so phrases never overlap. Returns false when nothing could be played.
 */
export function startAlarm(onStarted?: () => void, expiresAt = Infinity): boolean {
  stopAlarm()
  try {
    const Ctor = getAudioContextConstructor()
    if (!Ctor) return false
    context ??= new Ctor()
    const ctx = context
    const ownGeneration = generation

    if (ctx.state === "running") {
      return Date.now() <= expiresAt && runCycle(ctx, ownGeneration)
    }

    if (ctx.state === "suspended") {
      // The context may only become runnable a tick later; the generation check
      // inside the continuation keeps a stop in the meantime authoritative.
      void ctx
        .resume()
        .then(() => {
          if (ownGeneration !== generation) return
          if (ctx.state !== "running") return
          if (Date.now() > expiresAt) return
          if (runCycle(ctx, ownGeneration)) onStarted?.()
        })
        .catch(() => undefined)
      // Pending resume is not evidence that anything is sounding.
      return false
    }

    return false
  } catch {
    return false
  }
}

/** Silence the alarm immediately and cancel every scheduled repeat. */
export function stopAlarm(release = false): void {
  generation += 1
  if (repeatTimer !== null) {
    window.clearTimeout(repeatTimer)
    repeatTimer = null
  }
  for (const { oscillator, envelope } of liveVoices) {
    oscillator.onended = null
    try {
      // Pull the stop forward to now; a node that already ended may throw,
      // which is the desired state anyway.
      oscillator.stop()
    } catch {
      // Already finished.
    }
    // Always release the graph, even if the stop above threw.
    try {
      oscillator.disconnect()
      envelope.disconnect()
    } catch {
      // Already disconnected by `onended`.
    }
  }
  liveVoices.clear()
  if (release && context) {
    try { void context.close().catch(() => undefined) } catch { /* already closed */ }
    context = null
  }
}

/** Test seam: forget the cached context and drop any pending audio. */
export function resetAudioForTests(): void {
  stopAlarm()
  context = null
}
