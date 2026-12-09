/**
 * Static workout plans — a local snapshot of the Obsidian note
 * "План тренировок.md" (Грудь, плечи, трицепс / Спина, бицепс / Ноги, пресс). Nothing here is fetched or synced
 * at runtime; editing this file is how the plan changes.
 *
 * The plan itself never changes while the app runs. Only the per-exercise
 * weight/reps overrides, the chosen set count and the completed-set marks do.
 */

export interface Exercise {
  /** Stable key used for state and localStorage. Unique across all workouts. */
  id: string
  /** Name exactly as the source note writes it, alternatives included. */
  name: string
  /** Number of sets ("подходы") prescribed by the plan, and the default. */
  sets: number
  /**
   * Set counts the user may pick from, when the plan prescribes a range
   * ("2–3×..."). Absent for the fixed-set majority.
   */
  setOptions?: readonly number[]
  /** Default repetitions, free-form so "12–15" and "до отказа" are both fine. */
  reps: string
  /** Default weight, free-form, empty when the plan prescribes none. */
  weight: string
  /** Technique page on MuscleWiki. Built-in exercises only, for now. */
  guide?: string
}

export type WorkoutId = "pull" | "push" | "legs"

export interface Workout {
  id: WorkoutId
  /** Short label for the selector. */
  label: string
  /** Heading of the day, e.g. "Спина". */
  title: string
  exercises: readonly Exercise[]
}

/** Exercise pages of MuscleWiki, each one checked to exist. */
const MUSCLE_WIKI = "https://musclewiki.com/exercise/"

/**
 * The closest MuscleWiki page for each built-in exercise. Where MuscleWiki has
 * no exact match, the nearest movement stands in: the narrow-grip low row uses
 * the seated cable row, the decline-bench crunch the plain crunch.
 */
const GUIDES: Record<string, string> = {
  "lat-pulldown-wide": "machine-pulldown",
  "seated-row": "machine-seated-cable-row",
  "bent-over-row": "machine-seated-cable-row",
  "rear-delt-raise": "dumbbell-rear-delt-fly",
  "biceps-curl": "dumbbell-curl",
  "back-hyperextension": "machine-45-degree-back-extension",
  "bench-press": "barbell-bench-press",
  "incline-press": "barbell-incline-bench-press",
  "seated-dumbbell-press": "dumbbell-seated-overhead-press",
  "lateral-raise": "dumbbell-lateral-raise",
  "pec-deck": "machine-pec-fly",
  "triceps-extension": "cable-bar-pushdown",
  "leg-press": "machine-leg-press",
  "romanian-deadlift": "barbell-romanian-deadlift",
  "leg-curl": "machine-hamstring-curl",
  "leg-extension": "machine-leg-extension",
  "calf-raise": "machine-standing-calf-raises",
  "decline-crunch": "crunches",
}

function exercise(id: string, name: string, sets: number, reps: string): Exercise {
  return { id, name, sets, reps, weight: "", guide: `${MUSCLE_WIKI}${GUIDES[id]}` }
}

const PULL: Workout = {
  id: "pull",
  label: "Спина",
  title: "Спина, бицепс",
  exercises: [
    exercise("lat-pulldown-wide", "Подтягивания или тяга верхнего блока", 3, "6–10"),
    exercise("seated-row", "Горизонтальная тяга", 3, "8–12"),
    exercise("bent-over-row", "Тяга нижнего блока узким хватом", 3, "10–12"),
    exercise("rear-delt-raise", "Разведение гантелей в наклоне", 3, "12–15"),
    exercise("biceps-curl", "Бицепс стоя", 3, "10–12"),
    exercise("back-hyperextension", "Гиперэкстензия", 3, "12–15"),
  ],
}

const PUSH: Workout = {
  id: "push",
  label: "Грудь",
  title: "Грудь, плечи, трицепс",
  exercises: [
    exercise("bench-press", "Жим лёжа", 3, "6–10"),
    exercise("incline-press", "Жим на наклонной", 3, "8–12"),
    exercise("seated-dumbbell-press", "Жим гантелей сидя", 3, "8–12"),
    exercise("lateral-raise", "Разведение гантелей в стороны", 3, "12–15"),
    exercise("pec-deck", "«Бабочка»", 3, "12–15"),
    exercise("triceps-extension", "Трицепс на блоке", 3, "10–15"),
  ],
}

const LEGS: Workout = {
  id: "legs",
  label: "Ноги",
  title: "Ноги, пресс",
  exercises: [
    exercise("leg-press", "Жим ногами", 3, "8–12"),
    exercise("romanian-deadlift", "Румынская тяга", 3, "8–12"),
    exercise("leg-curl", "Сгибание ног лёжа", 3, "10–15"),
    exercise("leg-extension", "Разгибание ног", 3, "12–15"),
    exercise("calf-raise", "Подъём на икры стоя", 3, "10–15"),
    exercise("decline-crunch", "Пресс на наклонной скамье", 3, "12–15"),
  ],
}

export const WORKOUTS: Record<WorkoutId, Workout> = { push: PUSH, pull: PULL, legs: LEGS }

/** Selector order, matching the plan. */
export const WORKOUT_IDS = ["push", "pull", "legs"] as const

export const DEFAULT_WORKOUT_ID: WorkoutId = "pull"

export function isWorkoutId(value: unknown): value is WorkoutId {
  return typeof value === "string" && Object.hasOwn(WORKOUTS, value)
}

export function getWorkout(id: WorkoutId): Workout {
  return WORKOUTS[id]
}

/**
 * How many marks an exercise needs room for: its planned set count, or the
 * largest count it offers. Lowering the chosen count therefore never has to
 * resize (or discard) the marks array.
 */
export function maxSets(exercise: Exercise): number {
  return Math.max(exercise.sets, ...(exercise.setOptions ?? []))
}

/** Total sets of a workout at the plan's default set counts (18 each). */
export function plannedTotalSets(workout: Workout): number {
  return workout.exercises.reduce((total, exercise) => total + exercise.sets, 0)
}

/**
 * Between-set rest presets in seconds, offered as buttons in the timer panel.
 * Anything else the user wants is entered as a custom duration, so the panel
 * holds two presets and one "Своё время" choice rather than four buttons.
 */
export const REST_PRESETS = [90, 120] as const

export type RestPreset = (typeof REST_PRESETS)[number]

export const DEFAULT_REST_SECONDS: RestPreset = 90

/** Default rest after the last set of an exercise. */
export const DEFAULT_EXERCISE_REST_SECONDS = 180

/** Bounds for any editable rest duration, in seconds. */
export const MIN_REST_SECONDS = 1
export const MAX_REST_SECONDS = 3600

export function isRestPreset(value: unknown): value is RestPreset {
  return typeof value === "number" && (REST_PRESETS as readonly number[]).includes(value)
}

/** A rest duration the app accepts anywhere: whole seconds, 1…3600. */
export function isRestSeconds(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_REST_SECONDS &&
    value <= MAX_REST_SECONDS
  )
}

/** Whole seconds, 1…3600, as typed: a half-entered "" or "1e" is not a number. */
export function parseRestSeconds(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const number = Number(trimmed)
  return isRestSeconds(number) ? number : null
}

export const REST_SECONDS_MESSAGE = `Целое число секунд от ${MIN_REST_SECONDS} до ${MAX_REST_SECONDS}`
