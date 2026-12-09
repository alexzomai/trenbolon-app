import { describe, expect, it } from "vitest"

import {
  DEFAULT_EXERCISE_REST_SECONDS,
  DEFAULT_REST_SECONDS,
  DEFAULT_WORKOUT_ID,
  REST_PRESETS,
  WORKOUTS,
  WORKOUT_IDS,
  getWorkout,
  isRestPreset,
  isRestSeconds,
  parseRestSeconds,
  isWorkoutId,
  maxSets,
  plannedTotalSets,
} from "./workout-plan"

/** The source note, verbatim: six exercises per day, in order, as [name, sets, reps]. */
const SOURCE: Record<string, readonly (readonly [string, number, string])[]> = {
  pull: [
    ["Подтягивания или тяга верхнего блока", 3, "6–10"],
    ["Горизонтальная тяга", 3, "8–12"],
    ["Тяга нижнего блока узким хватом", 3, "10–12"],
    ["Разведение гантелей в наклоне", 3, "12–15"],
    ["Бицепс стоя", 3, "10–12"],
    ["Гиперэкстензия", 3, "12–15"],
  ],
  push: [
    ["Жим лёжа", 3, "6–10"],
    ["Жим на наклонной", 3, "8–12"],
    ["Жим гантелей сидя", 3, "8–12"],
    ["Разведение гантелей в стороны", 3, "12–15"],
    ["«Бабочка»", 3, "12–15"],
    ["Трицепс на блоке", 3, "10–15"],
  ],
  legs: [
    ["Жим ногами", 3, "8–12"],
    ["Румынская тяга", 3, "8–12"],
    ["Сгибание ног лёжа", 3, "10–15"],
    ["Разгибание ног", 3, "12–15"],
    ["Подъём на икры стоя", 3, "10–15"],
    ["Пресс на наклонной скамье", 3, "12–15"],
  ],
}

describe("plan shape", () => {
  it("offers exactly three workouts, Chest first, Back by default", () => {
    expect(WORKOUT_IDS).toEqual(["push", "pull", "legs"])
    expect(DEFAULT_WORKOUT_ID).toBe("pull")
    expect(WORKOUT_IDS.map((id) => WORKOUTS[id].label)).toEqual([
      "Грудь",
      "Спина",
      "Ноги",
    ])
  })

  it("has six exercises in every workout", () => {
    for (const id of WORKOUT_IDS) {
      expect(getWorkout(id).exercises).toHaveLength(6)
    }
  })

  it("totals 18 sets for every day", () => {
    for (const id of WORKOUT_IDS) {
      expect(plannedTotalSets(getWorkout(id))).toBe(18)
    }
  })

  it("uses globally unique exercise ids", () => {
    const ids = WORKOUT_IDS.flatMap((id) => getWorkout(id).exercises.map((e) => e.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("names each day by its muscle groups, with a short selector label", () => {
    expect(getWorkout("pull").title).toBe("Спина, бицепс")
    expect(getWorkout("push").title).toBe("Грудь, плечи, трицепс")
    expect(getWorkout("legs").title).toBe("Ноги, пресс")
    for (const id of WORKOUT_IDS) {
      expect(getWorkout(id)).not.toHaveProperty("description")
    }
  })

  it("keeps the rest presets and validates workout ids", () => {
    // Two presets plus a custom duration; anything else is entered by hand.
    expect(REST_PRESETS).toEqual([90, 120])
    expect(DEFAULT_REST_SECONDS).toBe(90)
    expect(DEFAULT_EXERCISE_REST_SECONDS).toBe(180)
    expect(isRestPreset(90)).toBe(true)
    expect(isRestPreset(60)).toBe(false)
    expect(isWorkoutId("push")).toBe(true)
    expect(isWorkoutId("arms")).toBe(false)
    expect(isWorkoutId("")).toBe(false)
    expect(isWorkoutId(undefined)).toBe(false)
  })

  it("accepts any whole number of rest seconds from 1 to 3600", () => {
    for (const seconds of [1, 60, 90, 100, 180, 3600]) {
      expect(isRestSeconds(seconds)).toBe(true)
    }
    for (const value of [0, -30, 3601, 90.5, NaN, Infinity, "90", null, undefined]) {
      expect(isRestSeconds(value)).toBe(false)
    }
  })

  it("rejects inherited object keys", () => {
    expect(isWorkoutId("constructor")).toBe(false)
    expect(isWorkoutId("toString")).toBe(false)
    expect(isWorkoutId("__proto__")).toBe(false)
  })
})

describe.each(WORKOUT_IDS)("%s day matches the source", (id) => {
  const exercises = getWorkout(id).exercises

  it("keeps the source names, set counts and rep ranges in order", () => {
    expect(exercises.map((exercise) => [exercise.name, exercise.sets, exercise.reps])).toEqual(
      SOURCE[id]
    )
  })

  it("prescribes three sets everywhere, with a fixed count", () => {
    for (const exercise of exercises) {
      expect(exercise.sets).toBe(3)
      expect(exercise.setOptions).toBeUndefined()
      expect(maxSets(exercise)).toBe(3)
    }
  })

  it("prescribes no weight at all, not even bodyweight", () => {
    expect(exercises.map((exercise) => exercise.weight)).toEqual(Array(6).fill(""))
  })

  it("carries no technique, drop-set or alternative hints beside the name", () => {
    for (const exercise of exercises) {
      expect(exercise).not.toHaveProperty("hint")
    }
  })
})

describe("the superseded plan is gone", () => {
  const names = WORKOUT_IDS.flatMap((id) => getWorkout(id).exercises.map((e) => e.name))

  it("dropped the exercises the new note leaves out", () => {
    for (const stale of [
      "Планка или скручивания на блоке",
      "Шраги со штангой/гантелями",
      "Подтягивания",
      "Сгибание шеи лёжа на спине с блином",
      "Гиперэкстензия на поясницу",
    ]) {
      expect(names).not.toContain(stale)
    }
  })

  it("has no leftover weights or rep ranges from the older notes", () => {
    const entries = WORKOUT_IDS.flatMap((id) =>
      getWorkout(id).exercises.flatMap((e) => [e.weight, e.reps])
    )
    for (const stale of ["10–13", "42–45", "свой вес", "до отказа", "8–10"]) {
      expect(entries).not.toContain(stale)
    }
  })
})

describe("parseRestSeconds", () => {
  it("reads whole seconds as typed, ignoring spaces around", () => {
    expect(parseRestSeconds("90")).toBe(90)
    expect(parseRestSeconds(" 1 ")).toBe(1)
    expect(parseRestSeconds("3600")).toBe(3600)
    expect(parseRestSeconds("007")).toBe(7)
  })

  it.each(["", " ", "0", "3601", "1.5", "1,5", "1e2", "-5", "90s", "1:30", "abc"])(
    "rejects %j",
    (value) => {
      expect(parseRestSeconds(value)).toBeNull()
    }
  )
})

describe("MuscleWiki guides", () => {
  const all = WORKOUT_IDS.flatMap((id) => WORKOUTS[id].exercises)

  it("link every built-in exercise to a MuscleWiki exercise page", () => {
    for (const exercise of all) {
      expect(exercise.guide, exercise.id).toMatch(/^https:\/\/musclewiki\.com\/exercise\/[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
  })

  it("send the exercises to the movement they are", () => {
    const slug = (id: string) => all.find((exercise) => exercise.id === id)!.guide!.split("/").at(-1)
    expect(slug("bench-press")).toBe("barbell-bench-press")
    expect(slug("romanian-deadlift")).toBe("barbell-romanian-deadlift")
    expect(slug("pec-deck")).toBe("machine-pec-fly")
    expect(slug("lateral-raise")).toBe("dumbbell-lateral-raise")
  })
})
