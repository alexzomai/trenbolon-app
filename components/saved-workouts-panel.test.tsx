import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ADD_CURRENT_LABEL, COPY_PROMPT_LABEL } from "./saved-workouts-panel"
import { WorkoutTracker } from "./workout-tracker"
import { AI_PROMPT, WORKOUTS_TEXT_KEY, parseWorkouts } from "@/lib/saved-workouts"
import { resetStorageHealthForTests } from "@/lib/workout-storage"

vi.mock("@/lib/beep", () => ({
  isAudioSupported: vi.fn(() => true),
  startAlarm: vi.fn(() => true),
  stopAlarm: vi.fn(),
  unlockAudio: vi.fn(),
  resetAudioForTests: vi.fn(),
}))

const TEXT = "## Моя\nОтдых: 2 мин\n\n1. Присед — 2×8, 40 кг\n2. Тяга — 1×до отказа\n"

beforeEach(() => {
  window.localStorage.clear()
  resetStorageHealthForTests()
  vi.clearAllMocks()
  vi.useFakeTimers({ now: 1_700_000_000_000 })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const click = (name: string | RegExp, scope: HTMLElement = document.body) =>
  fireEvent.click(within(scope).getByRole("button", { name }))
const dialog = () => screen.getByRole("dialog")
const alertDialog = () => screen.getByRole("alertdialog")
const area = () => within(dialog()).getByLabelText("Текст тренировок") as HTMLTextAreaElement
const write = (value: string) => fireEvent.change(area(), { target: { value } })
const stored = () => window.localStorage.getItem(WORKOUTS_TEXT_KEY)

function open(text?: string) {
  if (text !== undefined) window.localStorage.setItem(WORKOUTS_TEXT_KEY, text)
  render(<WorkoutTracker />)
  click("Мои тренировки")
}

describe("first use", () => {
  it("opens straight into the text and saves what was written", () => {
    open()
    expect(area().value).toBe("")
    expect(within(dialog()).getByRole("button", { name: "Сохранить" })).toBeDisabled()

    write(TEXT)
    expect(within(dialog()).getByRole("status")).toHaveTextContent("Тренировок: 1 · упражнений: 2")
    click("Сохранить", dialog())

    expect(stored()).toBe(TEXT)
    // Back on the list, with the one workout ready to start.
    expect(within(dialog()).getByRole("button", { name: "Запустить Моя" })).toHaveTextContent("упражнений: 2 · подходов: 3")
  })

  it("closes on cancel when nothing was written", () => {
    open()
    click("Отмена", dialog())
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("starting", () => {
  it("starts on one tap when no workout is in progress", () => {
    open(TEXT)
    click("Запустить Моя", dialog())

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Моя")
    expect(screen.getByText("0 / 3")).toBeInTheDocument()
    expect(screen.getByDisplayValue("40 кг")).toBeInTheDocument()
  })

  it("asks before replacing a workout in progress, and marks the running one", () => {
    open(TEXT)
    click("Запустить Моя", dialog())
    click(/подход 1:/i, screen.getAllByRole("listitem")[0])

    click("Мои тренировки")
    expect(within(dialog()).getByRole("button", { name: "Запустить Моя" })).toHaveTextContent("идёт сейчас")
    click("Запустить Моя", dialog())
    expect(alertDialog()).toHaveTextContent("Перезапустить «Моя»?")
    click("Отмена", alertDialog())
    expect(screen.getByText("1 / 3")).toBeInTheDocument()

    click("Запустить Моя", dialog())
    click("Запустить", alertDialog())
    expect(screen.getByText("0 / 3")).toBeInTheDocument()
  })
})

describe("editing", () => {
  it("shows the stored text with notes intact and saves the change", () => {
    const text = `${TEXT}\nмоя заметка\n`
    open(text)
    click("Изменить", dialog())
    expect(area().value).toBe(text)

    write(`${text}\n## Вторая\n- Жим — 3×10\n`)
    click("Сохранить", dialog())
    expect(within(dialog()).getAllByRole("button", { name: /^Запустить/ })).toHaveLength(2)
  })

  it("refuses to save text with a mistake and names the line", () => {
    open(TEXT)
    click("Изменить", dialog())
    write("## Моя\n1. Присед — 0×8")
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("Строка 2: число подходов — от 1 до 100.")
    expect(within(dialog()).getByRole("button", { name: "Сохранить" })).toBeDisabled()
    expect(stored()).toBe(TEXT)
  })

  it("points at list lines it did not understand", () => {
    open(TEXT)
    click("Изменить", dialog())
    write("## Моя\n1. Присед — 2×8\n2. Тяга три по десять")
    expect(dialog()).toHaveTextContent("пропущены строки: 3.")
  })

  it("adds the current workout as text", () => {
    open()
    click(ADD_CURRENT_LABEL, dialog())
    expect(area().value).toContain("## Спина, бицепс\n\n1. Подтягивания или тяга верхнего блока - 3x6-10\n")
    click("Сохранить", dialog())
    expect(within(dialog()).getByRole("button", { name: "Запустить Спина, бицепс" })).toBeInTheDocument()
  })

  it("copies a short format brief for an AI assistant", async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
    open()
    click(COPY_PROMPT_LABEL, dialog())
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(writeText).toHaveBeenCalledWith(AI_PROMPT)
    expect(dialog()).toHaveTextContent("Промпт скопирован")
    // The example inside the brief is itself valid.
    expect(parseWorkouts(AI_PROMPT)).toMatchObject({ errors: [], skipped: [] })
    expect(AI_PROMPT.length).toBeLessThan(350)
    vi.unstubAllGlobals()
  })

  describe("without the Clipboard API (a plain-HTTP address)", () => {
    const copyPrompt = async () => {
      open()
      click(COPY_PROMPT_LABEL, dialog())
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
    }
    afterEach(() => {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(document, "execCommand")
    })

    it("copies through a selection instead", async () => {
      let copied = ""
      Object.defineProperty(document, "execCommand", {
        configurable: true,
        value: vi.fn(() => {
          copied = document.querySelector<HTMLTextAreaElement>("textarea[readonly]")!.value
          return true
        }),
      })
      await copyPrompt()
      expect(document.execCommand).toHaveBeenCalledWith("copy")
      expect(copied).toBe(AI_PROMPT)
      expect(dialog()).toHaveTextContent("Промпт скопирован")
      // The helper field is gone again: only the editor's own text field is left.
      expect(document.querySelectorAll("textarea")).toHaveLength(1)
    })

    it("falls back to the selection when the Clipboard API refuses", async () => {
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: () => Promise.reject(new Error("denied")) } })
      Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn(() => true) })
      await copyPrompt()
      expect(document.execCommand).toHaveBeenCalledWith("copy")
      expect(dialog()).toHaveTextContent("Промпт скопирован")
    })

    it("says so when nothing could be copied", async () => {
      Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn(() => false) })
      await copyPrompt()
      expect(dialog()).toHaveTextContent("Не удалось скопировать")
      expect(document.querySelectorAll("textarea")).toHaveLength(1)
    })
  })

  it("reads text typed with plain x and - and shows ranges with a dash", () => {
    open("## Моя\n1. Жим сидя - 3x10-12, 16 кг\n")
    click("Запустить Моя", dialog())
    expect(screen.getByRole("listitem")).toHaveTextContent("3 × 10–12")
    expect(screen.getByDisplayValue("16 кг")).toBeInTheDocument()
  })

  it("gives own exercises no MuscleWiki link", () => {
    open(TEXT)
    click("Запустить Моя", dialog())
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
    expect(screen.getByText("Присед").tagName).toBe("SPAN")
  })

  it("removes every workout when the text is emptied", () => {
    open(TEXT)
    click("Изменить", dialog())
    write("")
    click("Сохранить", dialog())
    expect(stored()).toBe("")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("keeps unsaved text until the user confirms dropping it", () => {
    open(TEXT)
    click("Изменить", dialog())
    write(`${TEXT}\n## Вторая\n1. Жим — 3×10\n`)

    click("Отмена", dialog())
    click("Продолжить редактирование", alertDialog())
    expect(area().value).toContain("Вторая")

    fireEvent.keyDown(dialog(), { key: "Escape" })
    click("Отменить изменения", alertDialog())
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(stored()).toBe(TEXT)
  })

  it("keeps the text and says why when the write fails", () => {
    open(TEXT)
    click("Изменить", dialog())
    write("## Другая\n1. Жим — 3×10")
    const original = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === WORKOUTS_TEXT_KEY) throw Object.assign(new Error("full"), { name: "QuotaExceededError" })
      original.call(this, key, value)
    })
    click("Сохранить", dialog())
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("не хватает места")
    expect(area().value).toBe("## Другая\n1. Жим — 3×10")
  })
})
