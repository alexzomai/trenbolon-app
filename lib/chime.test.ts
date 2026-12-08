import { describe, expect, it } from "vitest"

import {
  CHIME_ALARM_SECONDS,
  CHIME_CYCLE_SECONDS,
  CHIME_NOTES,
  CHIME_NOTE_SECONDS,
  CHIME_PARTIALS,
  chimeSample,
} from "./chime"

const RATE = 8000

/** One phrase rendered at the media timeline's sample rate. */
function phrase(): number[] {
  const samples: number[] = []
  for (let i = 0; i < CHIME_CYCLE_SECONDS * RATE; i += 1) samples.push(chimeSample(i / RATE))
  return samples
}

describe("the chime", () => {
  it("rises through three notes, low enough for the 8 kHz timeline", () => {
    const pitches = CHIME_NOTES.map((note) => note.frequency)
    expect(pitches).toEqual([...pitches].sort((a, b) => a - b))
    expect(CHIME_NOTES.map((note) => note.offset)).toEqual([0, 0.14, 0.28])
    for (const { frequency } of CHIME_NOTES) {
      for (const { ratio } of CHIME_PARTIALS) expect(frequency * ratio).toBeLessThan(RATE / 2)
    }
  })

  it("never clips, even while all three notes ring together", () => {
    const peak = Math.max(...phrase().map(Math.abs))
    expect(peak).toBeGreaterThan(0.25)
    expect(peak).toBeLessThan(0.9)
  })

  it("starts from silence and has no click anywhere", () => {
    const samples = phrase()
    expect(samples[0]).toBe(0)
    // A click is a jump between neighbouring samples far beyond what the
    // highest partial at full level can produce.
    let jump = 0
    for (let i = 1; i < samples.length; i += 1) {
      jump = Math.max(jump, Math.abs(samples[i] - samples[i - 1]))
    }
    expect(jump).toBeLessThan(0.45)
  })

  it("rings out to silence, then pauses before repeating", () => {
    const lastNoteEnd = CHIME_NOTES.at(-1)!.offset + CHIME_NOTE_SECONDS
    expect(lastNoteEnd).toBeLessThan(CHIME_CYCLE_SECONDS)
    expect(Math.abs(chimeSample(lastNoteEnd - 0.01))).toBeLessThan(0.001)
    expect(chimeSample(lastNoteEnd + 0.1)).toBe(0)
    expect(chimeSample(CHIME_CYCLE_SECONDS + 0.05)).toBeCloseTo(chimeSample(0.05), 10)
  })
})

describe("the whole signal", () => {
  it("is the phrase played twice within three seconds", () => {
    expect(CHIME_ALARM_SECONDS).toBeLessThanOrEqual(3)
    const phrases = Math.floor(CHIME_ALARM_SECONDS / CHIME_CYCLE_SECONDS)
    expect(phrases).toBe(2)
    const lastNoteEnd = (phrases - 1) * CHIME_CYCLE_SECONDS + CHIME_NOTES.at(-1)!.offset + CHIME_NOTE_SECONDS
    expect(lastNoteEnd).toBeLessThanOrEqual(CHIME_ALARM_SECONDS)
  })
})
