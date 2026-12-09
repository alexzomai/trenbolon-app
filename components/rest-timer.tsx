"use client"

import { Check, ChevronDown, Pause, Play, SkipForward, Timer } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { flushSync } from "react-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { REST_PRESETS, REST_SECONDS_MESSAGE, parseRestSeconds } from "@/lib/workout-plan"
import {
  TIMER_DISABLED_LABEL,
  TIMER_STATUS_LABELS,
  formatDuration,
  type RestKind,
  type RestSettings,
  type TimerState,
} from "@/lib/workout-state"

interface RestTimerProps {
  timer: TimerState
  /** Milliseconds left, already derived from the deadline by the parent. */
  remainingMs: number
  /** Durations and the between-set selection. */
  rest: RestSettings
  /** Whether rest countdowns run at all. */
  timerEnabled: boolean
  soundEnabled: boolean
  audioSupported: boolean
  /**
   * Adopts a duration for one kind of rest. `mode` is only meaningful between
   * sets and says which of the two choices the user actually pressed.
   */
  onSelectDuration: (
    seconds: number,
    options?: { kind?: RestKind; mode?: RestSettings["mode"] }
  ) => void
  onPauseResume: () => void
  onSkip: () => void
  onSoundChange: (enabled: boolean) => void
  onTimerEnabledChange: (enabled: boolean) => void
  /** True only while the end-of-rest alarm is actually sounding. */
  alarmActive: boolean
  onStopAlarm: () => void
}

export const STOP_ALARM_LABEL = "Остановить сигнал"
export const TIMER_SWITCH_LABEL = "Таймер отдыха"
export const CUSTOM_REST_FIELD_LABEL = "Своё время отдыха между подходами, с"
export const EXERCISE_REST_FIELD_LABEL = "Между упражнениями, с"
export const APPLY_LABEL = "Применить"
export const REST_SETTINGS_LABEL = "Настройки отдыха"
export const PAUSE_LABEL = "Пауза"
export const RESUME_LABEL = "Продолжить"
export const SKIP_LABEL = "Пропустить"

/**
 * A seconds field that only ever commits a valid whole number, and only when
 * applied: typing does not restart a running rest, and an empty, fractional,
 * negative or oversized draft is reported instead of being stored.
 */
function SecondsField({
  title,
  label,
  committed,
  onApply,
  applyLabel,
}: {
  /** The short title shown in the row. */
  title: string
  /** The full accessible name of the field. */
  label: string
  /** The stored value. A change from elsewhere (reset, reload) refills the draft. */
  committed: number
  onApply: (seconds: number) => void
  applyLabel: string
}) {
  const id = useId()
  const errorId = `${id}-error`
  const [draft, setDraft] = useState(String(committed))
  const [seen, setSeen] = useState(committed)
  const [error, setError] = useState<string | null>(null)

  // Adjusting state during render rather than in an effect: no extra pass, and
  // the field never shows a stale draft after the session is reset or restored.
  if (seen !== committed) {
    setSeen(committed)
    setDraft(String(committed))
    setError(null)
  }

  const apply = () => {
    const seconds = parseRestSeconds(draft)
    if (seconds === null) {
      setError(REST_SECONDS_MESSAGE)
      return
    }
    setError(null)
    setDraft(String(seconds))
    onApply(seconds)
    setApplied((count) => count + 1)
    setFlashing(true)
  }

  // A short green flash on the tick confirms the value was taken. The count
  // only grows, so the icon replays its pop on each apply and never when
  // the flash fades.
  const [applied, setApplied] = useState(0)
  const [flashing, setFlashing] = useState(false)
  useEffect(() => {
    if (!flashing) return
    const timeout = window.setTimeout(() => setFlashing(false), 1200)
    return () => window.clearTimeout(timeout)
  }, [flashing, applied])

  return (
    // One settings row: the title on the left, the seconds and a tick on the
    // right. The error wraps onto its own line under them.
    <div className="flex min-h-13 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2">
      <Label htmlFor={id} className="min-w-0 flex-1 font-normal">
        {title}
      </Label>
      <div className="flex shrink-0 items-center gap-1">
        <Input
          id={id}
          value={draft}
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          className="h-9 w-16 border-transparent bg-background px-3 text-right tabular-nums"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            apply()
          }}
        />
        <span aria-hidden="true" className="text-sm text-muted-foreground">
          с
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={applyLabel}
          title={applyLabel}
          className={cn(
            "size-9 text-success transition-colors duration-300 hover:bg-background hover:text-success",
            flashing && "bg-success text-white hover:bg-success hover:text-white"
          )}
          onClick={apply}
        >
          <Check
            key={applied}
            aria-hidden="true"
            className="size-5 motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300"
          />
        </Button>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="basis-full text-sm text-destructive motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1"
        >
          {error}
        </p>
      )}
    </div>
  )
}

export function RestTimer({
  timer,
  remainingMs,
  rest,
  timerEnabled,
  soundEnabled,
  audioSupported,
  onSelectDuration,
  onPauseResume,
  onSkip,
  onSoundChange,
  onTimerEnabledChange,
  alarmActive,
  onStopAlarm,
}: RestTimerProps) {
  const headingId = useId()
  const soundId = useId()
  const timerId = useId()
  const settingsId = useId()

  const isPaused = timer.status === "paused"
  const isIdle = timer.status === "idle"
  const formatted = formatDuration(remainingMs)
  const customSelected = rest.mode === "custom"
  const pauseResumeLabel = isPaused ? RESUME_LABEL : PAUSE_LABEL

  // Collapsed on load so the first exercise stays above the fold on a phone.
  // The panel is only hidden, never unmounted: a draft typed into a seconds
  // field and the running countdown survive closing it.
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Stays true while the panel slides shut, so it is hidden only at the end.
  const [panelShown, setPanelShown] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelAnimation = useRef<Animation | null>(null)

  // The panel grows from and shrinks to nothing, top margin included, so
  // the cards below glide instead of jumping in both directions.
  const slidePanel = (opening: boolean) => {
    const panel = panelRef.current
    panelAnimation.current?.cancel()
    panelAnimation.current = null
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (!panel || typeof panel.animate !== "function" || reduce) {
      if (!opening) setPanelShown(false)
      return
    }
    const open = { height: `${panel.scrollHeight}px`, marginTop: "12px", opacity: 1 }
    const shut = { height: "0px", marginTop: "0px", opacity: 0 }
    panel.style.overflow = "hidden"
    // `fill: forwards` holds the last frame until the panel is really hidden:
    // without it the browser would paint the full panel for one frame between
    // the end of the animation and React hiding it.
    const animation = panel.animate(opening ? [shut, open] : [open, shut], {
      duration: 260,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
      fill: "forwards",
    })
    panelAnimation.current = animation
    animation.onfinish = () => {
      if (!opening) flushSync(() => setPanelShown(false))
      panel.style.overflow = ""
      panelAnimation.current = null
      animation.cancel()
    }
  }

  const toggleSettings = () => {
    const opening = !settingsOpen
    setSettingsOpen(opening)
    if (opening) {
      // Show first, then measure and grow once the browser has laid it out.
      flushSync(() => setPanelShown(true))
    }
    slidePanel(opening)
  }

  const slotRef = useRef<HTMLDivElement>(null)
  const timeRef = useRef<HTMLParagraphElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const [docked, setDocked] = useState(false)
  useEffect(() => {
    const slot = slotRef.current
    if (!slot || typeof IntersectionObserver === "undefined") return
    let current = false
    const observer = new IntersectionObserver(([entry]) => {
      const next = !entry.isIntersecting && entry.boundingClientRect.top < 0
      if (next === current) return
      current = next
      // FLIP: note where the time and the buttons are, switch the shape, then
      // glide them from the old place to the new one. Only transforms move,
      // so scrolling never stalls the way a view-transition snapshot does.
      const parts = [timeRef.current, controlsRef.current].filter((el) => el !== null)
      const first = parts.map((el) => el.getBoundingClientRect())
      flushSync(() => setDocked(next))
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
      parts.forEach((el, index) => {
        const from = first[index]
        const to = el.getBoundingClientRect()
        if (!to.height || typeof el.animate !== "function") return
        const scale = from.height / to.height
        el.animate(
          [
            {
              transformOrigin: "top left",
              transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})`,
            },
            { transformOrigin: "top left", transform: "none" },
          ],
          { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
        )
      })
    })
    observer.observe(slot)
    return () => observer.disconnect()
  }, [])

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-border bg-muted px-3 py-3 sm:px-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2
          id={headingId}
          className="flex items-center gap-2 text-[0.9rem] font-semibold sm:text-[0.95rem]"
        >
          <Timer aria-hidden="true" className="size-4 shrink-0 translate-y-px text-muted-foreground" />
          Отдых
        </h2>
        <p className="ml-auto text-[13px] text-muted-foreground" aria-live="polite">
          {/* «Готов к старту» is only noise on screen; screen readers keep it. */}
          {timerEnabled && isIdle ? (
            <span className="sr-only">{TIMER_STATUS_LABELS.idle}</span>
          ) : timerEnabled ? (
            TIMER_STATUS_LABELS[timer.status]
          ) : (
            TIMER_DISABLED_LABEL
          )}
        </p>
      </div>

      {/* The slot keeps the row's height in the card. Once it scrolls up out
          of view the row itself leaves the card and pins to the top of the
          screen as a pill, its time and buttons gliding into place. */}
      <div ref={slotRef} className="mt-2 min-h-11">
        <div
          className={cn(
            "flex items-center",
            docked
              ? "fixed top-[max(0.5rem,env(safe-area-inset-top))] left-1/2 z-40 -translate-x-1/2 gap-4 rounded-full border border-border bg-muted/90 py-1.5 pr-1.5 pl-5 shadow-lg shadow-black/50 backdrop-blur motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-200"
              : "gap-3"
          )}
        >
          <p
            role="timer"
            aria-live="off"
            aria-label={`Осталось ${formatted}`}
            ref={timeRef}
            className={cn(
              // Size before leading-none: tailwind-merge drops a line height
              // that an earlier text size would otherwise reset.
              docked ? "text-2xl" : "text-[2.75rem]",
              "leading-none font-semibold tabular-nums",
              // The rest is over and the signal is sounding: the digits breathe.
              alarmActive && "motion-safe:animate-pulse"
            )}
          >
            {formatted}
          </p>
          {/* Icon-only: the labels live in aria-label and title, so the row stays
              compact without losing the accessible names. */}
          <div
            ref={controlsRef}
            className={cn("ml-auto grid shrink-0 grid-cols-2", docked ? "gap-1.5" : "gap-2")}
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className={docked ? "size-10" : "size-11"}
              aria-label={pauseResumeLabel}
              title={pauseResumeLabel}
              disabled={isIdle || timer.status === "finished"}
              onClick={onPauseResume}
            >
              {isPaused ? (
                <Play aria-hidden="true" className="size-5" />
              ) : (
                <Pause aria-hidden="true" className="size-5" />
              )}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className={docked ? "size-10" : "size-11"}
              aria-label={SKIP_LABEL}
              title={SKIP_LABEL}
              disabled={isIdle}
              onClick={onSkip}
            >
              <SkipForward aria-hidden="true" className="size-5" />
            </Button>
          </div>
        </div>
      </div>

      <div
        role="group"
        aria-label="Длительность отдыха между подходами"
        className="mt-3 flex items-center gap-1.5"
      >
        {REST_PRESETS.map((seconds) => {
          const selected = !customSelected && rest.presetSeconds === seconds
          return (
            <Button
              key={seconds}
              type="button"
              variant="secondary"
              aria-pressed={selected}
              onClick={() => onSelectDuration(seconds, { mode: "preset" })}
              className={cn(
                "h-10 min-w-0 flex-1 px-1 text-sm font-normal",
                selected && "border-selected text-foreground"
              )}
            >
              {seconds} с
            </Button>
          )
        })}
        {/* A round button after the presets opens the settings. It is never
            outlined: an own duration shows as no preset being selected, and
            the big timer already reads that duration. */}
        <Button
          type="button"
          variant="secondary"
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          onClick={toggleSettings}
          aria-label={
            customSelected ? `${REST_SETTINGS_LABEL}, своё время ${rest.customSeconds} с` : REST_SETTINGS_LABEL
          }
          title={REST_SETTINGS_LABEL}
          className="size-10 shrink-0 px-0"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn("size-5 transition-transform duration-200", settingsOpen && "rotate-180")}
          />
        </Button>
      </div>

      {/* Stays mounted when collapsed so drafts survive, but the top margin is
          only applied when open: a `hidden` box must add no vertical space. */}
      <div
        id={settingsId}
        ref={panelRef}
        hidden={!panelShown}
        className={cn("flex flex-col gap-2", panelShown && "mt-3")}
      >
        {/* Grouped like a settings screen: switches in one group, durations in
            the other, each row a title on the left and its control on the right.
            Opening replays the groups' entrance, the second one a beat later. */}
        <div className="divide-y divide-[#3d3d40] overflow-hidden rounded-2xl bg-secondary motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-300 motion-safe:fill-mode-backwards">
          <div className="flex min-h-13 items-center gap-3 px-4 py-2">
            <Label htmlFor={timerId} className="min-w-0 flex-1 font-normal">
              {TIMER_SWITCH_LABEL}
            </Label>
            <Switch
              id={timerId}
              checked={timerEnabled}
              onCheckedChange={onTimerEnabledChange}
            />
          </div>
          <div className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2">
            <Label htmlFor={soundId} className="min-w-0 flex-1 font-normal">
              Звуковой сигнал в конце отдыха
            </Label>
            <Switch
              id={soundId}
              checked={soundEnabled}
              disabled={!audioSupported}
              onCheckedChange={onSoundChange}
            />
            {!audioSupported && (
              <span className="basis-full text-xs text-muted-foreground">
                Браузер не поддерживает воспроизведение звука
              </span>
            )}
          </div>
        </div>

        <div className="divide-y divide-[#3d3d40] overflow-hidden rounded-2xl bg-secondary motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-300 motion-safe:fill-mode-backwards motion-safe:delay-75">
          <SecondsField
            title="Между подходами"
            label={CUSTOM_REST_FIELD_LABEL}
            committed={rest.customSeconds}
            applyLabel={APPLY_LABEL}
            onApply={(seconds) => onSelectDuration(seconds, { mode: "custom" })}
          />
          <SecondsField
            title="Между упражнениями"
            label={EXERCISE_REST_FIELD_LABEL}
            committed={rest.exerciseSeconds}
            applyLabel={APPLY_LABEL}
            onApply={(seconds) => onSelectDuration(seconds, { kind: "exercise" })}
          />
        </div>
      </div>

      {alarmActive && (
        <Button
          type="button"
          onClick={onStopAlarm}
          className="mt-3 h-11 w-full font-normal motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-200"
        >
          {STOP_ALARM_LABEL}
        </Button>
      )}

      {/* Always mounted so the live region can announce, but it reserves no
          height while silent — otherwise the collapsed card ends in a blank
          strip below the duration buttons. */}
      <p
        role="status"
        aria-live="assertive"
        className={cn("text-center text-sm", alarmActive && "mt-2 min-h-5")}
      >
        {alarmActive && "Сигнал звучит — нажми «Остановить сигнал»."}
      </p>
    </section>
  )
}
