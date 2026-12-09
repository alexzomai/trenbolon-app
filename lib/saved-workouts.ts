/**
 * The user's own workouts: one plain Markdown text kept in localStorage.
 *
 *     ## Плечи и руки
 *     Отдых: 2 мин
 *
 *     1. Жим гантелей сидя - 3x10-12, 16 кг
 *     2. Махи в стороны - 2-4x12-15
 *     3. Подтягивания - 3 x до отказа
 *
 * A heading starts a workout, a list line shaped "название - подходы x повторения"
 * is an exercise. The text is written with characters a phone keyboard has at
 * hand ("x", "-"); typographic "×", "—" and "–" are read just the same, and the
 * app itself still shows ranges with a proper dash. Everything else is the user's own notes and is left alone, so
 * a plan written elsewhere can be pasted as it is. The text is the only stored
 * form: listing, starting and sharing all read it through `parseWorkouts`.
 */

import { getStorage } from "./storage-access"
import { DEFAULT_REST_SECONDS, isRestSeconds, type Exercise } from "./workout-plan"

export const WORKOUTS_TEXT_KEY = "ui-workout:workouts-md"
/** Catalog of the earlier JSON format; converted to text once, then left alone. */
export const LEGACY_WORKOUTS_KEY = "ui-workout:workouts"
export const MAX_SETS = 100
export const MAX_EXERCISES_PER_WORKOUT = 1000

export interface SavedWorkout {
  /** `user:<title>`: a separate namespace, so it cannot shadow a built-in workout. */
  id: `user:${string}`
  /** Same as the title; kept because the session shows both for built-in workouts. */
  label: string
  title: string
  exercises: readonly Exercise[]
  restSeconds: number
  soundEnabled: boolean
}

/** A workout as something to write down: no id needed. */
export type WorkoutText = Omit<SavedWorkout, "id" | "label">

export type WorkoutStorageError = "unavailable" | "quota" | "write-failed"

export type StorageResult<T> = { ok: true; value: T } | { ok: false; error: WorkoutStorageError }

const STORAGE_MESSAGES: Record<WorkoutStorageError, string> = {
  unavailable: "Хранилище браузера недоступно.",
  quota: "В хранилище браузера не хватает места.",
  "write-failed": "Не удалось записать данные в хранилище.",
}

export function storageErrorMessage(result: Extract<StorageResult<unknown>, { ok: false }>): string {
  return STORAGE_MESSAGES[result.error]
}

// --- validation of a running session's snapshot -----------------------------

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0
const sets = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SETS
const safeId = (value: unknown): value is string =>
  text(value) && !["__proto__", "constructor", "prototype"].includes(value)

export function isSavedWorkoutId(value: unknown): value is SavedWorkout["id"] {
  return typeof value === "string" && value.startsWith("user:") && value.length > 5
}

/**
 * Returns a deep copy of a well-formed saved workout, or null. Pure: the
 * session reducer and session storage use it to trust a snapshot.
 */
export function parseSavedWorkout(value: unknown): SavedWorkout | null {
  if (!object(value) || !isSavedWorkoutId(value.id)) return null
  if (!text(value.title) || !text(value.label) || typeof value.soundEnabled !== "boolean") return null
  if (!isRestSeconds(value.restSeconds)) return null
  const list = value.exercises
  if (!Array.isArray(list) || !list.length || list.length > MAX_EXERCISES_PER_WORKOUT) return null
  const ids = new Set<string>()
  const exercises: Exercise[] = []
  for (const item of list) {
    if (!object(item) || !safeId(item.id) || ids.has(item.id)) return null
    if (!text(item.name) || !sets(item.sets) || !text(item.reps) || typeof item.weight !== "string") return null
    const options = item.setOptions
    if (options !== undefined) {
      if (!Array.isArray(options) || !options.length || !options.every(sets)) return null
      if (!options.includes(item.sets) || new Set(options).size !== options.length) return null
    }
    ids.add(item.id)
    exercises.push({
      id: item.id, name: item.name, sets: item.sets, reps: item.reps, weight: item.weight,
      ...(options ? { setOptions: [...(options as number[])] } : {}),
    })
  }
  return {
    id: value.id, label: value.label, title: value.title, exercises,
    restSeconds: value.restSeconds, soundEnabled: value.soundEnabled,
  }
}

// --- text -> workouts --------------------------------------------------------

export interface ParsedWorkouts {
  workouts: SavedWorkout[]
  /** Problems that make the text unusable, each naming its line. */
  errors: string[]
  /** Numbers of list lines under a workout that are not exercises: probable typos. */
  skipped: number[]
}

const HEADING = /^#{1,6}\s+(.+?)\s*#*$/
const REST = /^(?:[-*+]\s+)?\**отдых\**\s*[:—–-]?\**\s*(\d+)(?::(\d{1,2}))?\s*(мин|м|сек|с)?/i
const LIST_ITEM = /^(?:[-*+]|\d+[.)])\s+(.+)$/
/** "название - 3x10-12, 16 кг"; sets may be a range "2-4"; ×, х and * work as x, — and – as -. */
const EXERCISE = /^(.+?)\s+[—–-]\s+(\d+)(?:\s*[–-]\s*(\d+))?\s*[×xх*]\s*(.+)$/i

function restSeconds(match: RegExpMatchArray): number {
  const [, amount, seconds, unit] = match
  if (seconds !== undefined) return Number(amount) * 60 + Number(seconds)
  return /^м/i.test(unit ?? "") ? Number(amount) * 60 : Number(amount)
}

export function parseWorkouts(source: string): ParsedWorkouts {
  const workouts: SavedWorkout[] = []
  const errors: string[] = []
  const skipped: number[] = []
  const titles = new Set<string>()
  // The workout being read. A heading without exercises (a document title, a
  // "Правила" section) never becomes one, and its list lines are just notes.
  let current: { title: string; rest: number; exercises: Exercise[]; notes: number[] } | null = null

  const finish = () => {
    if (!current || !current.exercises.length) return
    const { title, rest, exercises, notes } = current
    skipped.push(...notes)
    if (titles.has(title)) errors.push(`Название «${title}» встречается дважды: назовите тренировки по-разному.`)
    else if (exercises.length > MAX_EXERCISES_PER_WORKOUT) errors.push(`«${title}»: слишком много упражнений.`)
    else workouts.push({ id: `user:${title}`, label: title, title, exercises, restSeconds: rest, soundEnabled: true })
    titles.add(title)
  }

  source.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    const where = `Строка ${index + 1}`
    const heading = line.match(HEADING)
    if (heading) {
      finish()
      current = { title: heading[1], rest: DEFAULT_REST_SECONDS, exercises: [], notes: [] }
      return
    }
    if (!current || !line) return
    const rest = line.match(REST)
    if (rest) {
      const seconds = restSeconds(rest)
      if (isRestSeconds(seconds)) current.rest = seconds
      else errors.push(`${where}: отдых — от 1 секунды до 60 минут.`)
      return
    }
    const item = line.match(LIST_ITEM)
    if (!item) return
    const exercise = item[1].match(EXERCISE)
    if (!exercise) {
      current.notes.push(index + 1)
      return
    }
    const [, name, first, last, tail] = exercise
    const low = Number(first)
    const high = last === undefined ? low : Number(last)
    if (low < 1 || high > MAX_SETS || high < low) {
      errors.push(`${where}: число подходов — от 1 до ${MAX_SETS}.`)
      return
    }
    // Only the first comma splits, so "10–12, 17,5 кг" keeps its decimal comma.
    const comma = tail.indexOf(",")
    // A typed "10-12" is shown in the app as the range it is: "10–12".
    const reps = (comma < 0 ? tail : tail.slice(0, comma)).trim().replace(/(\d)\s*-\s*(\d)/g, "$1–$2")
    if (!reps) {
      errors.push(`${where}: после «x» укажите повторения.`)
      return
    }
    current.exercises.push({
      id: `e${current.exercises.length + 1}`,
      name: name.trim(),
      sets: high,
      reps,
      weight: comma < 0 ? "" : tail.slice(comma + 1).trim(),
      ...(high > low ? { setOptions: Array.from({ length: high - low + 1 }, (_, step) => low + step) } : {}),
    })
  })
  finish()
  return { workouts, errors, skipped }
}

// --- workouts -> text --------------------------------------------------------

function formatRest(seconds: number): string {
  return seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} с`
}

/** Writes workouts in the format `parseWorkouts` reads. */
export function formatWorkouts(workouts: readonly WorkoutText[]): string {
  return workouts
    .map((workout) => {
      const lines = [`## ${workout.title}`]
      if (workout.restSeconds !== DEFAULT_REST_SECONDS) lines.push(`Отдых: ${formatRest(workout.restSeconds)}`)
      lines.push("")
      workout.exercises.forEach((exercise, index) => {
        const options = exercise.setOptions ?? [exercise.sets]
        const low = Math.min(...options)
        const high = Math.max(...options)
        const count = high > low ? `${low}-${high}` : String(exercise.sets)
        const weight = exercise.weight.trim() ? `, ${exercise.weight.trim()}` : ""
        const reps = exercise.reps.replace(/–/g, "-")
        const times = /^\d/.test(reps) ? "x" : " x "
        lines.push(`${index + 1}. ${exercise.name} - ${count}${times}${reps}${weight}`)
      })
      return lines.join("\n")
    })
    .join("\n\n")
    .concat(workouts.length ? "\n" : "")
}

export const SAMPLE_TEXT = `## Плечи и руки
Отдых: 2 мин

1. Жим гантелей сидя - 3x10-12, 16 кг
2. Махи в стороны - 3x12-15, 8 кг
3. Подтягивания - 3 x до отказа
`

/** For an AI assistant: the format and an example, nothing else. */
export const AI_PROMPT = `Формат тренировки: «## название» начинает тренировку, упражнение — пункт списка «название - подходы x повторения, вес». Вес и строка «Отдых: …» необязательны.

Пример:

${SAMPLE_TEXT}`

// --- storage -----------------------------------------------------------------

type TextStorage = Pick<Storage, "getItem" | "setItem">

/** Text converted from the earlier JSON catalog, or "" when there is nothing usable. */
function legacyText(target: TextStorage): string {
  try {
    const data: unknown = JSON.parse(target.getItem(LEGACY_WORKOUTS_KEY) ?? "null")
    if (!object(data) || !Array.isArray(data.workouts)) return ""
    return formatWorkouts(
      data.workouts.map(parseSavedWorkout).filter((workout): workout is SavedWorkout => workout !== null),
    )
  } catch {
    return ""
  }
}

/** No browser access until a method is called, so importing is safe during SSR. */
export function createWorkoutsStore(storageProvider: () => TextStorage | null = getStorage) {
  const storage = (): TextStorage | null => {
    try { return storageProvider() } catch { return null }
  }

  function load(): StorageResult<string> {
    const target = storage()
    if (!target) return { ok: false, error: "unavailable" }
    try {
      return { ok: true, value: target.getItem(WORKOUTS_TEXT_KEY) ?? legacyText(target) }
    } catch {
      return { ok: false, error: "unavailable" }
    }
  }

  function save(value: string): StorageResult<string> {
    const target = storage()
    if (!target) return { ok: false, error: "unavailable" }
    try {
      target.setItem(WORKOUTS_TEXT_KEY, value)
      return { ok: true, value }
    } catch (error) {
      const quota = object(error) && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
      return { ok: false, error: quota ? "quota" : "write-failed" }
    }
  }

  return { load, save }
}

export const workoutsStore = createWorkoutsStore()
