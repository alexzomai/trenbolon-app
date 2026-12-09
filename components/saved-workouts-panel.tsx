"use client"

import { Library } from "lucide-react"
import { useEffect, useId, useMemo, useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  AI_PROMPT,
  SAMPLE_TEXT,
  formatWorkouts,
  parseWorkouts,
  storageErrorMessage,
  workoutsStore,
  type SavedWorkout,
} from "@/lib/saved-workouts"
import {
  isInProgress,
  restSecondsFor,
  setsFor,
  workoutOf,
  type WorkoutState,
} from "@/lib/workout-state"

export const LIBRARY_BUTTON_LABEL = "Мои тренировки"
export const ADD_CURRENT_LABEL = "Добавить текущую тренировку"
export const COPY_PROMPT_LABEL = "Скопировать промпт для нейросети"

const LINK_CLASS =
  "min-h-11 text-left text-sm underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

/** The Clipboard API needs HTTPS; the selection fallback covers a plain-HTTP address. */
async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fall through to the selection-based copy.
  }
  const area = document.createElement("textarea")
  area.value = value
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.opacity = "0"
  document.body.appendChild(area)
  area.select()
  try {
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    area.remove()
  }
}

interface SavedWorkoutsPanelProps {
  /** Needed to write down "the current workout" and to know whether a start replaces progress. */
  state: WorkoutState
  /** Called after any confirmation. */
  onStart: (workout: SavedWorkout) => void
}

/** What the session is doing right now, with the edits made to it, as text. */
function currentText(state: WorkoutState): string {
  const workout = workoutOf(state)
  return formatWorkouts([
    {
      title: workout.title,
      // The between-set duration, not whatever countdown happens to be running.
      restSeconds: restSecondsFor(state, "set"),
      soundEnabled: state.soundEnabled,
      exercises: workout.exercises.map((exercise) => ({
        ...exercise,
        sets: setsFor(state, exercise),
        reps: state.reps[exercise.id] ?? exercise.reps,
        weight: state.weights[exercise.id] ?? exercise.weight,
      })),
    },
  ])
}

function setCount(workout: SavedWorkout): number {
  return workout.exercises.reduce((total, exercise) => total + exercise.sets, 0)
}

export function SavedWorkoutsPanel({ state, onStart }: SavedWorkoutsPanelProps) {
  const textId = useId()
  const statusId = useId()
  const [open, setOpen] = useState(false)
  /** The stored text, as last read or written. */
  const [saved, setSaved] = useState("")
  const [loadError, setLoadError] = useState<string | null>(null)
  /** The text being edited; null while the list is shown. */
  const [draft, setDraft] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pendingStart, setPendingStart] = useState<SavedWorkout | null>(null)
  const [discard, setDiscard] = useState<"close" | "cancel" | null>(null)
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null)

  const workouts = useMemo(() => parseWorkouts(saved).workouts, [saved])
  const parsed = useMemo(() => (draft === null ? null : parseWorkouts(draft)), [draft])
  const dirty = draft !== null && draft !== saved

  // A typed plan must survive an accidental reload or tab close.
  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", guard)
    return () => window.removeEventListener("beforeunload", guard)
  }, [dirty])

  const close = () => {
    setOpen(false)
    setDraft(null)
    setDiscard(null)
    setSaveError(null)
    setCopied(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      // Escape or a tap outside must not silently drop typed text.
      if (dirty) setDiscard("close")
      else close()
      return
    }
    const loaded = workoutsStore.load()
    const text = loaded.ok ? loaded.value : ""
    setSaved(text)
    setLoadError(loaded.ok ? null : storageErrorMessage(loaded))
    // Nothing to list yet: go straight to writing.
    setDraft(loaded.ok && parseWorkouts(text).workouts.length === 0 ? text : null)
    setOpen(true)
  }

  const leaveEditor = () => {
    // With nothing saved there is no list to go back to.
    if (workouts.length === 0) close()
    else {
      setDraft(null)
      setDiscard(null)
      setSaveError(null)
    }
  }

  const handleSave = () => {
    if (draft === null || !parsed || parsed.errors.length) return
    const result = workoutsStore.save(draft)
    if (!result.ok) {
      // The text stays exactly as typed so the user can retry.
      setSaveError(`Не удалось сохранить: ${storageErrorMessage(result)}`)
      return
    }
    setSaved(draft)
    setSaveError(null)
    if (parsed.workouts.length === 0) close()
    else setDraft(null)
  }

  const start = (workout: SavedWorkout) => {
    close()
    onStart(workout)
  }

  const runningId = state.snapshot?.id ?? null
  const restart = pendingStart !== null && pendingStart.id === runningId

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button type="button" variant="secondary" className="h-11 w-full px-3 font-normal">
            <Library aria-hidden="true" className="size-4" />
            {LIBRARY_BUTTON_LABEL}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh]">
          <DialogHeader>
            <DialogTitle>{LIBRARY_BUTTON_LABEL}</DialogTitle>
            <DialogDescription>
              {draft === null
                ? "Нажмите на тренировку, чтобы начать её."
                : "Заголовок — тренировка, строка под ним — упражнение. Хранится только в этом браузере."}
            </DialogDescription>
          </DialogHeader>

          {draft === null ? (
            <>
              <DialogBody className="flex flex-col gap-2">
                {loadError && (
                  <p role="alert" className="text-sm text-destructive">
                    Не удалось загрузить тренировки: {loadError}
                  </p>
                )}
                <ul aria-label="Мои тренировки" className="flex list-none flex-col gap-2 p-0">
                  {workouts.map((workout) => (
                    <li key={workout.id}>
                      <button
                        type="button"
                        aria-label={`Запустить ${workout.title}`}
                        className="flex min-h-14 w-full flex-col justify-center rounded-2xl border border-border px-4 py-2 text-left outline-none transition duration-200 hover:bg-secondary motion-safe:active:scale-[0.98] focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={() => (isInProgress(state) ? setPendingStart(workout) : start(workout))}
                      >
                        <span className="font-semibold break-words">{workout.title}</span>
                        <span className="text-sm text-muted-foreground">
                          упражнений: {workout.exercises.length} · подходов: {setCount(workout)}
                          {runningId === workout.id ? " · идёт сейчас" : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11 grow px-3 font-normal"
                  disabled={loadError !== null}
                  onClick={() => setDraft(saved)}
                >
                  Изменить
                </Button>
                <Button type="button" variant="secondary" className="h-11 grow px-3 font-normal" onClick={close}>
                  Закрыть
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogBody className="flex flex-col gap-2">
                <textarea
                  id={textId}
                  aria-label="Текст тренировок"
                  aria-describedby={statusId}
                  aria-invalid={parsed?.errors.length ? true : undefined}
                  rows={12}
                  value={draft}
                  spellCheck={false}
                  placeholder={SAMPLE_TEXT}
                  className="min-h-48 w-full resize-none rounded-2xl border border-input bg-transparent p-3.5 font-mono text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
                  onChange={(event) => {
                    setDraft(event.target.value)
                    setSaveError(null)
                  }}
                />
                <div id={statusId} className="flex flex-col gap-1 text-sm">
                  {parsed && parsed.errors.length > 0 ? (
                    <ul role="alert" className="list-none p-0 text-destructive">
                      {parsed.errors.map((error) => (
                        <li key={error} className="break-words">{error}</li>
                      ))}
                    </ul>
                  ) : parsed && parsed.workouts.length > 0 ? (
                    <p role="status" className="text-muted-foreground">
                      Тренировок: {parsed.workouts.length} · упражнений:{" "}
                      {parsed.workouts.reduce((total, workout) => total + workout.exercises.length, 0)}
                    </p>
                  ) : draft.trim() ? (
                    <p className="text-muted-foreground">
                      Тренировок не найдено. Пример: «## Плечи», ниже «1. Жим сидя - 3x10-12, 16 кг».
                    </p>
                  ) : null}
                  {parsed && parsed.skipped.length > 0 && (
                    <p className="text-muted-foreground">
                      Не похожи на упражнение и пропущены строки: {parsed.skipped.join(", ")}.
                    </p>
                  )}
                  {saveError && (
                    <p role="alert" className="text-destructive">{saveError}</p>
                  )}
                </div>
                <div className="flex flex-col items-start">
                  <button
                    type="button"
                    className={LINK_CLASS}
                    onClick={() => {
                      const base = draft.trimEnd()
                      setDraft(`${base}${base ? "\n\n" : ""}${currentText(state)}`)
                    }}
                  >
                    {ADD_CURRENT_LABEL}
                  </button>
                  <button
                    type="button"
                    className={LINK_CLASS}
                    onClick={() => void copyText(AI_PROMPT).then((ok) => setCopied(ok ? "ok" : "failed"))}
                  >
                    {COPY_PROMPT_LABEL}
                  </button>
                  {copied && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {copied === "ok"
                        ? "Промпт скопирован."
                        : "Не удалось скопировать: браузер запретил доступ к буферу обмена."}
                    </p>
                  )}
                </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  className="h-11 grow px-3"
                  disabled={!dirty || !parsed || parsed.errors.length > 0}
                  onClick={handleSave}
                >
                  Сохранить
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11 grow px-3 font-normal"
                  onClick={() => (dirty ? setDiscard("cancel") : leaveEditor())}
                >
                  Отмена
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingStart !== null}
        onOpenChange={(next) => {
          if (!next) setPendingStart(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {restart ? "Перезапустить" : "Запустить"} «{pendingStart?.title ?? ""}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Текущий прогресс, изменённые веса и повторения, таймер и настройки будут сброшены.
              Продолжить?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingStart) start(pendingStart)
              }}
            >
              Запустить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={discard !== null}
        onOpenChange={(next) => {
          if (!next) setDiscard(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отменить изменения?</AlertDialogTitle>
            <AlertDialogDescription>Несохранённый текст будет потерян.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Продолжить редактирование</AlertDialogCancel>
            <AlertDialogAction onClick={() => (discard === "close" ? close() : leaveEditor())}>
              Отменить изменения
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
