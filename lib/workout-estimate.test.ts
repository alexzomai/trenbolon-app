import { describe, expect, it } from "vitest"

import { DEFAULT_SET_MS, estimateWorkout } from "./workout-estimate"
import { createInitialState, workoutReducer, type WorkoutState } from "./workout-state"

const T0 = 1_700_000_000_000
const SET = DEFAULT_SET_MS
const REST = 90_000
const LONG_REST = 180_000

function toggle(state: WorkoutState, exerciseId: string, setIndex: number, now: number) {
  return workoutReducer(state, { type: "toggle-set", exerciseId, setIndex, now })
}

function timerOff(state: WorkoutState = createInitialState("push")) {
  return workoutReducer(state, { type: "set-timer-enabled", enabled: false })
}

describe("before the first set", () => {
  it("counts every set and every rest but the one after the last set", () => {
    const estimate = estimateWorkout(createInitialState(), T0)
    expect(estimate.sets).toBe(18)
    expect(estimate.exercises).toBe(6)
    expect(estimate.remaining).toBe(18 * SET + 12 * REST + 5 * LONG_REST)
    expect(estimate.finish).toBe(T0 + estimate.remaining)
    expect(estimate.paused).toBe(false)
  })

  it("counts the rests all the same with the rest timer switched off", () => {
    expect(estimateWorkout(timerOff(), T0).remaining).toBe(
      estimateWorkout(createInitialState("push"), T0).remaining
    )
  })

  it("does not count down while nothing is marked", () => {
    const state = createInitialState()
    expect(estimateWorkout(state, T0 + 600_000).remaining).toBe(estimateWorkout(state, T0).remaining)
  })

  it("follows the rest settings", () => {
    const state = createInitialState()
    const longer = { ...state, rest: { ...state.rest, exerciseSeconds: 200 } }
    expect(estimateWorkout(longer, T0).remaining).toBe(
      estimateWorkout(state, T0).remaining + 5 * 20_000
    )
  })
})

describe("with the rest timer on", () => {
  it("adds the live rest once and keeps the finish time steady while it runs", () => {
    const state = toggle(createInitialState("push"), "bench-press", 0, T0)
    const start = estimateWorkout(state, T0)
    // 17 sets left: the running rest, then 11 short and 5 long rests after them.
    expect(start.remaining).toBe(17 * SET + REST + 11 * REST + 5 * LONG_REST)

    const later = estimateWorkout(state, T0 + 10_000)
    expect(later.remaining).toBe(start.remaining - 10_000)
    expect(later.finish).toBe(start.finish)
  })

  it("holds the finish back while the rest is paused", () => {
    let state = toggle(createInitialState("push"), "bench-press", 0, T0)
    state = workoutReducer(state, { type: "pause", now: T0 + 30_000 })

    const paused = estimateWorkout(state, T0 + 30_000)
    expect(paused.paused).toBe(true)
    expect(estimateWorkout(state, T0 + 300_000).remaining).toBe(paused.remaining)
  })

  it("counts the next set down once the rest is over, but no further", () => {
    let state = toggle(createInitialState("push"), "bench-press", 0, T0)
    state = workoutReducer(state, { type: "tick", now: T0 + REST })
    expect(state.timer.status).toBe("finished")

    const afterRest = estimateWorkout(state, T0 + REST).remaining
    expect(afterRest).toBe(17 * SET + 11 * REST + 5 * LONG_REST)
    expect(estimateWorkout(state, T0 + REST + 20_000).remaining).toBe(afterRest - 20_000)
    // A set that drags on does not eat into the sets after it.
    expect(estimateWorkout(state, T0 + REST + 600_000).remaining).toBe(afterRest - SET)
  })
})

describe("with the rest timer off", () => {
  it("still counts the rest after a marked set, and counts it down", () => {
    const state = toggle(timerOff(), "bench-press", 0, T0)
    expect(state.timer.status).toBe("idle")

    const start = estimateWorkout(state, T0)
    expect(start.remaining).toBe(17 * SET + REST + 11 * REST + 5 * LONG_REST)
    expect(start.paused).toBe(false)

    const resting = estimateWorkout(state, T0 + 60_000)
    expect(resting.remaining).toBe(start.remaining - 60_000)
    expect(resting.finish).toBe(start.finish)
  })

  it("matches the estimate of the same moment with the timer on", () => {
    const on = toggle(createInitialState("push"), "bench-press", 0, T0)
    const off = toggle(timerOff(), "bench-press", 0, T0)
    for (const elapsed of [0, 30_000, 89_000]) {
      expect(estimateWorkout(off, T0 + elapsed).remaining).toBe(
        estimateWorkout(on, T0 + elapsed).remaining
      )
    }
  })

  it("counts the longer rest after the last set of an exercise", () => {
    let state = timerOff()
    state = toggle(state, "bench-press", 0, T0)
    state = toggle(state, "bench-press", 1, T0 + SET + REST)
    state = toggle(state, "bench-press", 2, T0 + 2 * (SET + REST))
    expect(state.lastSet).toEqual({ at: T0 + 2 * (SET + REST), kind: "exercise" })

    // Exactly on plan, so the pace is 1: 15 sets, this long rest, 10 + 4 more.
    expect(estimateWorkout(state, T0 + 2 * (SET + REST)).remaining).toBe(
      15 * SET + LONG_REST + 10 * REST + 4 * LONG_REST
    )
  })

  it("stops counting down once the rest and one set have gone by", () => {
    const state = toggle(timerOff(), "bench-press", 0, T0)
    const start = estimateWorkout(state, T0).remaining
    expect(estimateWorkout(state, T0 + 3_600_000).remaining).toBe(start - REST - SET)
  })

  it("is continuous across the next mark when the pace is on plan", () => {
    let state = toggle(timerOff(), "bench-press", 0, T0)
    const before = estimateWorkout(state, T0 + REST + SET).remaining
    state = toggle(state, "bench-press", 1, T0 + REST + SET)
    // The set just finished is gone and its rest takes its place: no jump.
    expect(estimateWorkout(state, T0 + REST + SET).remaining).toBe(before)
  })
})

describe("learning the pace", () => {
  /** Mark the first `count` sets of the bench press, `cycle` ms apart. */
  function paced(cycle: number, count = 3) {
    let state = timerOff()
    for (let index = 0; index < count; index += 1) {
      state = toggle(state, "bench-press", index, T0 + index * cycle)
    }
    return { state, at: T0 + (count - 1) * cycle }
  }

  it("stretches the estimate for a slower session and shrinks it for a faster one", () => {
    const planned = paced(SET + REST)
    const slow = paced(2 * (SET + REST))
    const fast = paced((SET + REST) / 2)

    const onPlan = estimateWorkout(planned.state, planned.at).remaining
    expect(estimateWorkout(slow.state, slow.at).remaining).toBeGreaterThan(onPlan * 1.3)
    expect(estimateWorkout(fast.state, fast.at).remaining).toBeLessThan(onPlan * 0.9)
  })

  it("needs two marked sets before it moves off the plan", () => {
    const one = toggle(timerOff(), "bench-press", 0, T0)
    expect(estimateWorkout(one, T0).remaining).toBe(17 * SET + REST + 11 * REST + 5 * LONG_REST)
  })

  it("stays within bounds however odd the session", () => {
    const stalled = paced(6 * 3_600_000)
    const instant = paced(1)
    const plan = 15 * SET + LONG_REST + 10 * REST + 4 * LONG_REST

    expect(estimateWorkout(stalled.state, stalled.at).remaining).toBe(plan * 2.5)
    expect(estimateWorkout(instant.state, instant.at).remaining).toBe(plan * 0.4)
  })
})

describe("progress and completion", () => {
  it("reflects an undone set", () => {
    const state = timerOff()
    const marked = toggle(state, "bench-press", 0, T0)
    expect(estimateWorkout(marked, T0).sets).toBe(17)

    const undone = toggle(marked, "bench-press", 0, T0 + 1_000)
    expect(estimateWorkout(undone, T0 + 1_000).sets).toBe(18)
    // Nothing is marked, so the stale mark no longer counts anything down.
    expect(estimateWorkout(undone, T0 + 600_000).remaining).toBe(
      estimateWorkout(state, T0).remaining
    )
  })

  it("is zero once every set is marked", () => {
    const state = createInitialState()
    for (const marks of Object.values(state.completed)) marks.fill(true)
    expect(estimateWorkout(state, T0)).toMatchObject({ remaining: 0, finish: T0, sets: 0 })
  })
})
