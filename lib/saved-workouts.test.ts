import { beforeEach, describe, expect, it } from "vitest"

import {
  LEGACY_WORKOUTS_KEY,
  SAMPLE_TEXT,
  WORKOUTS_TEXT_KEY,
  createWorkoutsStore,
  formatWorkouts,
  parseSavedWorkout,
  parseWorkouts,
} from "./saved-workouts"

describe("parseWorkouts", () => {
  it("reads the sample", () => {
    const { workouts, errors, skipped } = parseWorkouts(SAMPLE_TEXT)
    expect(errors).toEqual([])
    expect(skipped).toEqual([])
    expect(workouts).toEqual([
      {
        id: "user:Плечи и руки",
        label: "Плечи и руки",
        title: "Плечи и руки",
        restSeconds: 120,
        soundEnabled: true,
        exercises: [
          { id: "e1", name: "Жим гантелей сидя", sets: 3, reps: "10–12", weight: "16 кг" },
          { id: "e2", name: "Махи в стороны", sets: 3, reps: "12–15", weight: "8 кг" },
          { id: "e3", name: "Подтягивания", sets: 3, reps: "до отказа", weight: "" },
        ],
      },
    ])
    // Everything it returns is a valid session snapshot.
    expect(parseSavedWorkout(workouts[0])).toEqual(workouts[0])
  })

  it("takes a plan written elsewhere as it is: title, days, notes", () => {
    const { workouts, errors, skipped } = parseWorkouts(`# План тренировок

## День 1 — Спина, бицепс

1. Подтягивания или тяга верхнего блока — 4×6–10
2. Бицепс стоя — 3×10–12

## День 2 — Ноги

- Жим ногами - 4x8-12
* Румынская тяга – 3 х 8–12, 17,5 кг

## Правила

- **Вес:** подбирайте так, чтобы оставалось 1–2 повторения в запасе.
- **Отдых:** 2–3 минуты между подходами.
`)
    expect(errors).toEqual([])
    expect(skipped).toEqual([])
    expect(workouts.map((workout) => workout.title)).toEqual(["День 1 — Спина, бицепс", "День 2 — Ноги"])
    expect(workouts[0].restSeconds).toBe(90)
    expect(workouts[1].exercises).toEqual([
      { id: "e1", name: "Жим ногами", sets: 4, reps: "8–12", weight: "" },
      { id: "e2", name: "Румынская тяга", sets: 3, reps: "8–12", weight: "17,5 кг" },
    ])
  })

  it.each([
    ["Отдых: 45", 45],
    ["Отдых: 45 с", 45],
    ["отдых 3 мин", 180],
    ["Отдых: 1:30", 90],
    ["- **Отдых:** 2 мин", 120],
  ])("reads the rest line %s", (line, seconds) => {
    expect(parseWorkouts(`## А\n${line}\n1. Жим — 1×5`).workouts[0].restSeconds).toBe(seconds)
  })

  it("turns a range of sets into a choice, defaulting to the largest", () => {
    const [workout] = parseWorkouts("## А\n1. Махи — 2–4×12").workouts
    expect(workout.exercises[0]).toMatchObject({ sets: 4, setOptions: [2, 3, 4] })
  })

  it("reports list lines that are not exercises without failing", () => {
    const result = parseWorkouts("## А\n1. Жим — 3×10\n2. Присед 3 по 10\nпросто заметка")
    expect(result.errors).toEqual([])
    expect(result.skipped).toEqual([3])
    expect(result.workouts[0].exercises).toHaveLength(1)
  })

  it("names the line of what it cannot accept", () => {
    expect(parseWorkouts("## А\n1. Жим — 0×10").errors).toEqual(["Строка 2: число подходов — от 1 до 100."])
    expect(parseWorkouts("## А\n1. Жим — 4–2×10").errors).toHaveLength(1)
    expect(parseWorkouts("## А\nОтдых: 90 мин\n1. Жим — 1×5").errors).toEqual([
      "Строка 2: отдых — от 1 секунды до 60 минут.",
    ])
    expect(parseWorkouts("## А\n1. Жим — 1×5\n## А\n1. Жим — 1×5").errors).toEqual([
      "Название «А» встречается дважды: назовите тренировки по-разному.",
    ])
  })

  it("finds nothing in empty or heading-less text", () => {
    expect(parseWorkouts("").workouts).toEqual([])
    expect(parseWorkouts("1. Жим — 3×10").workouts).toEqual([])
    expect(parseWorkouts("## Пусто\n\nтекст").workouts).toEqual([])
  })
})

describe("formatWorkouts", () => {
  it("round-trips through the parser", () => {
    const { workouts } = parseWorkouts("## А\nОтдых: 75\n1. Махи — 2–4×12–15, 8 кг\n2. Жим — 3×до отказа\n\n## Б\n- Тяга — 1×5")
    // The app shows a range with a dash however it was typed.
    expect(workouts[0].exercises[0].reps).toBe("12–15")
    const text = formatWorkouts(workouts)
    expect(text).toBe("## А\nОтдых: 75 с\n\n1. Махи - 2-4x12-15, 8 кг\n2. Жим - 3 x до отказа\n\n## Б\n\n1. Тяга - 1x5\n")
    expect(parseWorkouts(text).workouts).toEqual(workouts)
    expect(formatWorkouts([])).toBe("")
  })
})

describe("workouts store", () => {
  beforeEach(() => localStorage.clear())

  it("keeps the text exactly as written", () => {
    const store = createWorkoutsStore()
    expect(store.load()).toEqual({ ok: true, value: "" })
    expect(store.save("## А\nмоя заметка\n1. Жим — 1×5")).toMatchObject({ ok: true })
    expect(localStorage.getItem(WORKOUTS_TEXT_KEY)).toBe("## А\nмоя заметка\n1. Жим — 1×5")
    expect(store.load()).toEqual({ ok: true, value: "## А\nмоя заметка\n1. Жим — 1×5" })
  })

  it("converts the earlier JSON catalog until text is saved", () => {
    localStorage.setItem(LEGACY_WORKOUTS_KEY, JSON.stringify({
      version: 1,
      workouts: [{
        id: "user:1", label: "Н", title: "Ноги", restSeconds: 120, soundEnabled: false,
        exercises: [{ id: "x", name: "Присед", sets: 3, reps: "8", weight: "40 кг" }],
      }],
    }))
    const store = createWorkoutsStore()
    expect(store.load()).toEqual({ ok: true, value: "## Ноги\nОтдых: 2 мин\n\n1. Присед - 3x8, 40 кг\n" })
    store.save("")
    expect(store.load()).toEqual({ ok: true, value: "" })
    localStorage.setItem(LEGACY_WORKOUTS_KEY, "{broken")
    localStorage.removeItem(WORKOUTS_TEXT_KEY)
    expect(store.load()).toEqual({ ok: true, value: "" })
  })

  it("reports an unavailable or full storage instead of throwing", () => {
    expect(createWorkoutsStore(() => null).load()).toEqual({ ok: false, error: "unavailable" })
    expect(createWorkoutsStore(() => { throw new Error("denied") }).save("x")).toEqual({ ok: false, error: "unavailable" })
    const full = { getItem: () => null, setItem: () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }) } }
    expect(createWorkoutsStore(() => full).save("x")).toEqual({ ok: false, error: "quota" })
  })
})
