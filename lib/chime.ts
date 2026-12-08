/**
 * The end-of-rest sound, described once so that both players produce the same
 * thing: the Web Audio alarm builds it from oscillators, the media timeline
 * renders it into PCM samples.
 *
 * A soft three-note chime rising through a C major chord (E5, G5, C6). Each
 * note is a sine with a quiet octave overtone, struck quickly and left to ring
 * out like a bell, then a pause before the phrase repeats.
 */

/** Notes of one phrase: pitch in Hz and start within the phrase, in seconds. */
export const CHIME_NOTES = [
  { frequency: 659.25, offset: 0 },
  { frequency: 783.99, offset: 0.14 },
  { frequency: 1046.5, offset: 0.28 },
] as const

/** Partials of every note, as multiples of its pitch with their level. */
export const CHIME_PARTIALS = [
  { ratio: 1, gain: 0.3 },
  { ratio: 2, gain: 0.06 },
] as const

/** How long a note rings, in seconds. */
export const CHIME_NOTE_SECONDS = 1.1
/** Rise time of a note: short enough to sound struck, long enough not to click. */
export const CHIME_ATTACK_SECONDS = 0.012
/** Level a note has died down to when it is cut off — inaudible. */
export const CHIME_FLOOR = 0.0001
/** One phrase, start to start of the next, in seconds. */
export const CHIME_CYCLE_SECONDS = 1.5
/** The whole signal: the phrase twice, then silence. Long enough to notice, no more. */
export const CHIME_ALARM_SECONDS = 3

/** Loudness of a note `elapsed` seconds after it was struck, 0…1. */
function envelope(elapsed: number): number {
  if (elapsed < 0 || elapsed >= CHIME_NOTE_SECONDS) return 0
  if (elapsed < CHIME_ATTACK_SECONDS) return elapsed / CHIME_ATTACK_SECONDS
  // The same exponential fall the oscillators are ramped along.
  const decay = (elapsed - CHIME_ATTACK_SECONDS) / (CHIME_NOTE_SECONDS - CHIME_ATTACK_SECONDS)
  return CHIME_FLOOR ** decay
}

/** The repeating chime at `seconds` from its start, as a sample within −1…1. */
export function chimeSample(seconds: number): number {
  const phrase = seconds % CHIME_CYCLE_SECONDS
  let sample = 0
  for (const { frequency, offset } of CHIME_NOTES) {
    const elapsed = phrase - offset
    const level = envelope(elapsed)
    if (level === 0) continue
    for (const { ratio, gain } of CHIME_PARTIALS) {
      sample += Math.sin(2 * Math.PI * frequency * ratio * elapsed) * gain * level
    }
  }
  return sample
}
