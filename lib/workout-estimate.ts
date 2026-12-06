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
/** Marks closer together than this are one burst: sets done earlier, marked together. */
const BURST_MS = 20_000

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

function restMsOf(state: WorkoutState): RestMs {
  return {
    set: restSecondsFor(state, "set") * 1000,
    exercise: restSecondsFor(state, "exercise") * 1000,
  }
}

/** Open sets per exercise, in plan order. */
function openSets(state: WorkoutState): number[] {
  return workoutOf(state).exercises.map((exercise) =>
    Math.max(0, setsFor(state, exercise) - countCompletedFor(state, exercise))
  )
}

/**
 * How this session runs against the plan: the time between the first and the
 * last marked set, divided by what the same stretch takes on paper — the
 * default set time plus the configured rests. Above 1 the user is slower than
 * planned (longer breaks, changing plates), below 1 faster (rests cut short).
 *
 * One extra on-paper cycle is mixed in, so the figure settles gradually instead
 * of jumping after the second mark. `carry` — plan time already behind the last
 * marked set — counts as done too, so the first mark of several made at once
 * does not read as one very slow set.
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
  const planned = (done - 1) * DEFAULT_SET_MS + rests + state.lastSet.carry
  const prior = DEFAULT_SET_MS + restMs.set
  const pace = (prior + elapsed) / (prior + planned)
  return Math.min(MAX_PACE, Math.max(MIN_PACE, pace))
}

/**
 * Where the workout stands since the last mark, measured along the plan: first
 * the rest that mark earned, then the sets of the exercise in hand with their
 * rests. `rest` is the length of that first rest, `position` how much of the
 * stretch is already behind.
 *
 * Time keeps counting while nothing is marked — people mark late, and several
 * sets at once — but only to the end of the exercise in hand. Past that the
 * position stops, so a long break cannot eat the rest of the workout.
 */
function stretchOf(
  state: WorkoutState,
  now: number,
  restMs: RestMs,
  pace: number,
  carry = (state.lastSet?.carry ?? 0) * pace
): { rest: number; position: number } {
  const { lastSet, timer } = state
  if (lastSet === null || countCompleted(state) === 0) return { rest: 0, position: 0 }

  const open = openSets(state)
  const inHand = open.find(Boolean) ?? 0
  if (!inHand) return { rest: 0, position: 0 }
  const exercises = open.filter(Boolean).length

  // With a live countdown the timer itself says how long the rest is and how
  // much of it is gone, which also covers a pause and a duration changed mid-rest.
  const live = state.timerEnabled && (timer.status === "running" || timer.status === "paused")
  const rest = live ? timer.durationSeconds * 1000 : restMs[lastSet.kind] * pace

  const since = Math.max(0, now - lastSet.at)
  let position: number
  if (live) position = carry + Math.max(0, rest - remainingMs(timer, now))
  // The timer is on and idle: the rest ran out or was skipped, so it is behind.
  else if (state.timerEnabled) position = Math.max(carry + since, rest)
  // A switched-off timer shows no countdown, but the rest is taken all the same.
  else position = carry + since

  const horizon =
    rest +
    (inHand * DEFAULT_SET_MS + (inHand - 1) * restMs.set + (exercises > 1 ? restMs.exercise : 0)) *
      pace
  return { rest, position: Math.min(horizon, position) }
}

/**
 * How far past the set being marked the workout already is, in plan time: the
 * position reached since the previous mark, less what that set and the rest
 * before it take. Zero for a set marked on time; the time of the sets still to
 * be marked when several are marked at once, which keeps the estimate from
 * dropping mark by mark.
 *
 * An earlier carry is passed on only within a burst. A mark on its own shows
 * the sets it assumed were never marked, so that head start is dropped and only
 * this set's own lateness counts — which is how a slow session is told from a
 * late mark, one set later.
 */
export function carryAfterMark(state: WorkoutState, now: number): number {
  const restMs = restMsOf(state)
  const pace = paceOf(state, restMs)
  const burst = state.lastSet !== null && now - state.lastSet.at < BURST_MS
  const { rest, position } = stretchOf(state, now, restMs, pace, burst ? undefined : 0)
  return Math.max(0, position - rest - DEFAULT_SET_MS * pace) / pace
}

/**
 * When the workout will end. Counts every open set and every rest between them
 * — whether or not the rest timer is switched on, and no rest after the final
 * set — scaled by the session's own pace. Between marks the figure counts down
 * in real time.
 */
export function estimateWorkout(state: WorkoutState, now: number): WorkoutEstimate {
  const open = openSets(state)
  const exercises = open.filter(Boolean).length
  const sets = open.reduce((total, count) => total + count, 0)
  if (!sets) return { remaining: 0, finish: now, sets, exercises, paused: false }

  const restMs = restMsOf(state)
  const pace = paceOf(state, restMs)

  // A rest follows every open set but the very last one of the workout.
  const futureRests = (sets - exercises) * restMs.set + Math.max(0, exercises - 1) * restMs.exercise
  const { rest, position } = stretchOf(state, now, restMs, pace)
  const remaining = Math.round((sets * DEFAULT_SET_MS + futureRests) * pace + rest - position)

  const paused = state.timerEnabled && state.timer.status === "paused"
  return { remaining, finish: now + remaining, sets, exercises, paused }
}
