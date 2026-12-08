import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { chimeSample } from "./chime"
import { ALARM_SECONDS, makeRestWav, RestAudio } from "./rest-audio"

class FakeAudio {
  static instances: FakeAudio[] = []
  static playResult: () => Promise<void> = () => Promise.resolve()
  currentTime = 0
  paused = false
  ended = false
  loop = false
  preload = ""
  onpause: (() => void) | null = null
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeupdate: (() => void) | null = null
  play = vi.fn(() => FakeAudio.playResult())
  pause = vi.fn(() => { this.paused = true; this.onpause?.() })
  load = vi.fn()
  removeAttribute = vi.fn()
  constructor(public src: string) { FakeAudio.instances.push(this) }
}

beforeEach(() => {
  vi.useFakeTimers({ now: 100_000 })
  FakeAudio.instances = []
  FakeAudio.playResult = () => Promise.resolve()
  vi.stubGlobal("Audio", FakeAudio)
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test")
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe("finite PCM timeline", () => {
  it("contains a real silent rest then finite audible alarm, without looping", () => {
    const view = new DataView(makeRestWav(1000))
    expect(view.getUint32(24, true)).toBe(8000)
    expect(view.getUint32(40, true)).toBe((1 + ALARM_SECONDS) * 8000 * 2)
    for (let i = 44; i < 44 + 16000; i += 2) expect(view.getInt16(i, true)).toBe(0)
    expect(view.getInt16(44 + 16000 + 101 * 2, true)).not.toBe(0)
  })
  it.each([-1, NaN, Infinity, 600001])("bounds allocation for %s", (ms) => {
    expect(() => makeRestWav(ms)).toThrow(RangeError)
  })
})

describe("rest media lifecycle", () => {
  it("aligns delayed loading to the wall-clock deadline, without an early false interruption", async () => {
    let resolve!: () => void
    FakeAudio.playResult = () => new Promise<void>((done) => { resolve = done })
    const audio = new RestAudio()
    audio.start(190_000)
    vi.setSystemTime(105_000)
    audio.reconcile()
    expect(audio.ownsDeadline(190_000)).toBe(true)
    resolve(); await Promise.resolve()
    expect(FakeAudio.instances[0].currentTime).toBe(5)
    audio.stop()
  })
  it("cancels play that resolves after its deadline, rather than sounding late", async () => {
    let resolve!: () => void
    FakeAudio.playResult = () => new Promise<void>((done) => { resolve = done })
    const audio = new RestAudio()
    audio.start(190_000)
    vi.setSystemTime(195_000)
    resolve(); await Promise.resolve()
    expect(audio.ownsDeadline(190_000)).toBe(false)
    expect(FakeAudio.instances[0].pause).toHaveBeenCalledOnce()
  })
  it("starts play synchronously and owns one deadline", async () => {
    const audio = new RestAudio()
    expect(audio.start(190_000)).toBe(true)
    const media = FakeAudio.instances[0]
    expect(media.play).toHaveBeenCalledTimes(1)
    expect(media.loop).toBe(false)
    await Promise.resolve()
    vi.setSystemTime(190_000); media.currentTime = 90
    expect(audio.isAlarm()).toBe(true)
    expect(audio.ownsDeadline(190_000)).toBe(true)
    audio.stop()
    expect(media.pause).toHaveBeenCalledOnce()
    expect(media.removeAttribute).toHaveBeenCalledWith("src")
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test")
    expect(audio.isAlarm()).toBe(false)
  })
  it("replaces rather than overlaps and ignores an old play resolution", async () => {
    let resolve!: () => void
    FakeAudio.playResult = () => new Promise<void>((done) => { resolve = done })
    const notify = vi.fn()
    const audio = new RestAudio(notify)
    audio.start(190_000)
    const old = FakeAudio.instances[0]
    audio.stop(); resolve(); await Promise.resolve()
    expect(notify).not.toHaveBeenCalledWith("playing")
    audio.start(160_000)
    expect(old.pause).toHaveBeenCalledOnce()
    expect(audio.ownsDeadline(160_000)).toBe(true)
    audio.stop()
  })
  it("surfaces autoplay rejection and releases the failed source", async () => {
    FakeAudio.playResult = () => Promise.reject(new Error("NotAllowedError"))
    const notify = vi.fn()
    const audio = new RestAudio(notify)
    audio.start(190_000)
    await Promise.resolve(); await Promise.resolve()
    expect(notify).toHaveBeenLastCalledWith("blocked")
    expect(audio.ownsDeadline(190_000)).toBe(false)
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  })
  it("does not ring a suspended track late on unlock", async () => {
    const notify = vi.fn()
    const audio = new RestAudio(notify)
    audio.start(190_000); await Promise.resolve()
    vi.setSystemTime(195_000)
    FakeAudio.instances[0].currentTime = 20
    audio.reconcile()
    expect(notify).toHaveBeenLastCalledWith("interrupted")
    expect(audio.isAlarm()).toBe(false)
    expect(FakeAudio.instances[0].play).toHaveBeenCalledOnce()
  })
  it("allows on-time background playback without JS at the deadline", async () => {
    const audio = new RestAudio()
    audio.start(190_000); await Promise.resolve()
    vi.setSystemTime(192_000); FakeAudio.instances[0].currentTime = 92
    audio.reconcile()
    expect(audio.isAlarm()).toBe(true)
    expect(FakeAudio.instances[0].play).toHaveBeenCalledOnce()
    audio.stop()
  })
  it("clears resources at natural end and when the OS pauses playback", async () => {
    const notify = vi.fn()
    const audio = new RestAudio(notify)
    audio.start(190_000); await Promise.resolve()
    FakeAudio.instances[0].onended?.()
    expect(audio.ownsDeadline(190_000)).toBe(false)
    audio.start(160_000); await Promise.resolve()
    FakeAudio.instances[1].onpause?.()
    expect(notify).toHaveBeenLastCalledWith("interrupted")
    expect(audio.ownsDeadline(160_000)).toBe(false)
  })
  it("never starts expired/restored deadlines or unbounded tracks", () => {
    const audio = new RestAudio()
    expect(audio.start(99_000)).toBe(false)
    expect(audio.start(800_000)).toBe(false)
    expect(FakeAudio.instances).toHaveLength(0)
  })
})

describe("three-second signal", () => {
  it("is at most three seconds long and ends in silence", () => {
    expect(ALARM_SECONDS).toBeLessThanOrEqual(3)
    const view = new DataView(makeRestWav(0))
    const samples = (view.byteLength - 44) / 2
    expect(samples).toBe(ALARM_SECONDS * 8000)
    // Audible while it lasts…
    let loudest = 0
    for (let i = 0; i < samples; i += 1) loudest = Math.max(loudest, Math.abs(view.getInt16(44 + i * 2, true)))
    expect(loudest).toBeGreaterThan(3000)
    // …and already quiet at the cut, so the track does not end in a click.
    expect(Math.abs(view.getInt16(view.byteLength - 2, true))).toBeLessThan(40)
    expect(Math.abs(chimeSample(ALARM_SECONDS - 0.001))).toBeLessThan(0.001)
  })

  it("stops counting as an alarm once the three seconds are over", async () => {
    const audio = new RestAudio()
    audio.start(190_000); await Promise.resolve()
    FakeAudio.instances[0].currentTime = 92
    expect(audio.isAlarm(192_000)).toBe(true)
    expect(audio.isAlarm(190_000 + ALARM_SECONDS * 1000)).toBe(false)
    audio.stop()
  })
})

describe("lock-screen description", () => {
  const metadata: Array<Record<string, unknown>> = []
  class FakeMetadata {
    constructor(init: Record<string, unknown>) { metadata.push(init) }
  }
  const session: { metadata: unknown } = { metadata: null }

  beforeEach(() => {
    metadata.length = 0
    session.metadata = null
  })
  afterEach(() => {
    Reflect.deleteProperty(navigator, "mediaSession")
  })

  it("names the track and gives it the app icon when playback starts", () => {
    Object.defineProperty(navigator, "mediaSession", { configurable: true, value: session })
    vi.stubGlobal("MediaMetadata", FakeMetadata)
    const audio = new RestAudio()
    audio.start(190_000)
    expect(metadata).toEqual([
      {
        title: "Отдых",
        artist: "Trenbolon",
        artwork: [{ src: "/apple-icon.png", sizes: "512x512", type: "image/png" }],
      },
    ])
    expect(session.metadata).toBeInstanceOf(FakeMetadata)
    audio.stop()
  })

  it("plays the same without the Media Session API", () => {
    const audio = new RestAudio()
    expect(audio.start(190_000)).toBe(true)
    expect(FakeAudio.instances[0].play).toHaveBeenCalledOnce()
    audio.stop()
  })

  it("plays the same when the browser refuses the description", () => {
    Object.defineProperty(navigator, "mediaSession", { configurable: true, value: session })
    vi.stubGlobal("MediaMetadata", class { constructor() { throw new Error("no artwork") } })
    const audio = new RestAudio()
    expect(audio.start(190_000)).toBe(true)
    expect(FakeAudio.instances[0].play).toHaveBeenCalledOnce()
    audio.stop()
  })
})
