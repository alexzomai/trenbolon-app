import {
  countCompleted,
  countCompletedFor,
  remainingMs,
  restSecondsFor,
  setsFor,
  workoutOf,
  type WorkoutState,
} from "./workout-state"

/** How long one set is assumed to take; the session's own pace then scales it. */
export const DEFAULT_SET_MS = 45_000
/** Bounds for the learned pace, so one odd stretch cannot skew the estimate. */
const MIN_PACE = 0.4
const MAX_PACE = 2.5

export interface WorkoutEstimate {
  /** Milliseconds until the last set is done. */
  remaining: number
  /** Timestamp at which that happens. */
  finish: number
  /** Sets still open. */
  sets: number
  /** Exercises that still have an open set. */
  exercises: number
  /** True while a paused rest holds the finish time back. */
  paused: boolean
}

type RestMs = Record<"set" | "exercise", number>

/**
 * How this session runs against the plan: the time between the first and the
 * last marked set, divided by what the same stretch takes on paper — the
 * default set time plus the configured rests. Above 1 the user is slower than
 * planned (longer breaks, changing plates), below 1 faster (rests cut short).
 *
 * One extra on-paper cycle is mixed in, so the figure settles gradually instead
 * of jumping after the second mark.
 */
function paceOf(state: WorkoutState, restMs: RestMs): number {
  const { startedAt } = state.clock
  const done = countCompleted(state)
  if (startedAt === null || state.lastSet === null || done < 2) return 1

  const elapsed = state.lastSet.at - startedAt
  if (elapsed <= 0) return 1

  let rests = 0
  let touched = 0
  for (const exercise of workoutOf(state).exercises) {
    const count = countCompletedFor(state, exercise)
    if (count === 0) continue
    touched += 1
    rests += (count - 1) * restMs.set
  }
  rests += (touched - 1) * restMs.exercise

  // The clock starts at the first mark, so it covers `done - 1` sets of work.
  const planned = (done - 1) * DEFAULT_SET_MS + rests
  const prior = DEFAULT_SET_MS + restMs.set
  const pace = (prior + elapsed) / (prior + planned)
  return Math.min(MAX_PACE, Math.max(MIN_PACE, pace))
}

/**
 * How much of the stretch since the last mark is still ahead, relative to one
 * full set: the unfinished part of the rest, less the part of the next set
 * already spent. With a live countdown the timer itself is the answer, which
 * also covers a pause and a duration changed mid-rest.
 */
function currentStretchMs(state: WorkoutState, now: number, restMs: RestMs, pace: number): number {
  const live = state.timer.status === "running" || state.timer.status === "paused"
  if (state.timerEnabled && live) return remainingMs(state.timer, now)

  if (state.lastSet === null || countCompleted(state) === 0) return 0
  const since = Math.max(0, now - state.lastSet.at)
  const rest = restMs[state.lastSet.kind] * pace
  // A switched-off timer shows no countdown, but the rest is taken all the same.
  // With the timer on and idle, the rest is over: it ran out or was skipped.
  const restLeft = state.timerEnabled ? 0 : Math.max(0, rest - since)
  const working = Math.min(DEFAULT_SET_MS * pace, Math.max(0, since - rest))
  return restLeft - working
}

/**
 * When the workout will end. Counts every open set and every rest between them
 * — whether or not the rest timer is switched on, and no rest after the final
 * set — scaled by the session's own pace. Between marks the figure counts down
 * in real time.
 */
export function estimateWorkout(state: WorkoutState, now: number): WorkoutEstimate {
  const open = workoutOf(state).exercises.map((exercise) =>
    Math.max(0, setsFor(state, exercise) - countCompletedFor(state, exercise))
  )
  const exercises = open.filter(Boolean).length
  const sets = open.reduce((total, count) => total + count, 0)
  if (!sets) return { remaining: 0, finish: now, sets, exercises, paused: false }

  const restMs: RestMs = {
    set: restSecondsFor(state, "set") * 1000,
    exercise: restSecondsFor(state, "exercise") * 1000,
  }
  const pace = paceOf(state, restMs)

  // A rest follows every open set but the very last one of the workout.
  const futureRests = (sets - exercises) * restMs.set + Math.max(0, exercises - 1) * restMs.exercise
  const remaining = Math.round(
    (sets * DEFAULT_SET_MS + futureRests) * pace + currentStretchMs(state, now, restMs, pace)
  )

  const paused = state.timerEnabled && state.timer.status === "paused"
  return { remaining, finish: now + remaining, sets, exercises, paused }
}
