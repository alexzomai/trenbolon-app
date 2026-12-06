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
    // Unmarked time counts to the end of the exercise in hand and its rest, no further.
    expect(estimateWorkout(state, T0 + REST + 3_600_000).remaining).toBe(
      afterRest - (2 * SET + REST + LONG_REST)
    )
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
    expect(state.lastSet).toEqual({ at: T0 + 2 * (SET + REST), kind: "exercise", carry: 0 })

    // Exactly on plan, so the pace is 1: 15 sets, this long rest, 10 + 4 more.
    expect(estimateWorkout(state, T0 + 2 * (SET + REST)).remaining).toBe(
      15 * SET + LONG_REST + 10 * REST + 4 * LONG_REST
    )
  })

  it("stops counting down at the end of the exercise in hand", () => {
    const state = toggle(timerOff(), "bench-press", 0, T0)
    const start = estimateWorkout(state, T0).remaining
    // This rest, the two sets left with the rest between them, and the long rest.
    expect(estimateWorkout(state, T0 + 3_600_000).remaining).toBe(
      start - REST - (2 * SET + REST + LONG_REST)
    )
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
    // A late mark may be a late mark, so slowness is believed one set later.
    expect(estimateWorkout(slow.state, slow.at).remaining).toBeGreaterThan(onPlan * 1.1)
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

    const slowest = estimateWorkout(stalled.state, stalled.at).remaining
    expect(slowest).toBeLessThanOrEqual(plan * 2.5)
    expect(slowest).toBeGreaterThan(plan * 2)
    expect(estimateWorkout(instant.state, instant.at).remaining).toBe(plan * 0.4)
  })
})

describe("marking late, several sets at once", () => {
  /** One set marked, then nothing for `gap` ms: the state and the moment after the gap. */
  function afterGap(gap: number, state = timerOff()) {
    return { state: toggle(state, "bench-press", 0, T0), at: T0 + gap }
  }

  /** Mark the two remaining bench-press sets a second apart, as one burst. */
  function burst(state: WorkoutState, at: number) {
    const first = toggle(state, "bench-press", 1, at)
    const second = toggle(first, "bench-press", 2, at + 1_000)
    return { first, second }
  }

  it("does not drop when the sets done meanwhile are marked together", () => {
    // Two more sets done on plan; the user marks both right after the second.
    const { state, at } = afterGap(2 * (REST + SET))
    const before = estimateWorkout(state, at).remaining

    const { first, second } = burst(state, at)
    expect(estimateWorkout(first, at).remaining).toBe(before)
    // The second tap came a second later, and that second went by as well.
    expect(estimateWorkout(second, at + 1_000).remaining).toBe(before - 1_000)
    // Nothing else is left over: the long rest has only just begun.
    expect(second.lastSet).toEqual({ at: at + 1_000, kind: "exercise", carry: 1_000 })
  })

  it("does not drop with the rest timer on either", () => {
    let state = toggle(createInitialState("push"), "bench-press", 0, T0)
    state = workoutReducer(state, { type: "tick", now: T0 + REST })
    const at = T0 + 2 * (REST + SET)
    const before = estimateWorkout(state, at).remaining

    const { first, second } = burst(state, at)
    expect(estimateWorkout(first, at).remaining).toBe(before)
    expect(estimateWorkout(second, at + 1_000).remaining).toBe(before - 1_000)
  })

  it("does not take a burst for a slow session", () => {
    const { state, at } = afterGap(2 * (REST + SET))
    const { second } = burst(state, at)
    // Three sets in the time three sets take: exactly on plan.
    expect(estimateWorkout(second, at + 1_000).remaining).toBe(
      15 * SET + LONG_REST + 10 * REST + 4 * LONG_REST - 1_000
    )
  })

  it("carries the time over through a burst that ends mid-exercise", () => {
    const { state, at } = afterGap(2 * (REST + SET))
    const first = toggle(state, "bench-press", 1, at)
    expect(first.lastSet?.carry).toBe(REST + SET)
    // Still counting down from where the plan says the workout is.
    expect(estimateWorkout(first, at + 10_000).remaining).toBe(
      estimateWorkout(first, at).remaining - 10_000
    )
  })

  it("drops a head start that the next mark does not confirm", () => {
    const { state, at } = afterGap(2 * (REST + SET))
    const late = toggle(state, "bench-press", 1, at)
    // On its own, a full cycle later: the set assumed done was this one.
    const next = toggle(late, "bench-press", 2, at + REST + SET)
    expect(next.lastSet?.carry).toBe(0)
  })

  it("believes a long break only to the end of the exercise", () => {
    const { state, at } = afterGap(3_600_000)
    const { second } = burst(state, at)
    // The long rest counts as taken, and nothing of the next exercise.
    expect(second.lastSet?.carry).toBe(LONG_REST)
    expect(estimateWorkout(second, at + 1_000).remaining).toBeGreaterThan(
      (15 * SET + 10 * REST + 4 * LONG_REST) * 0.9
    )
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
