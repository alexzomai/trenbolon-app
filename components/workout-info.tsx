"use client"

import { Info } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { type WorkoutDefinition } from "@/lib/workout-state"

export const INFO_BUTTON_LABEL = "Информация о тренировке"

export interface HiddenMark {
  id: string
  name: string
  /** Marks parked beyond the chosen set count. */
  count: number
}

interface WorkoutInfoProps {
  /** The running workout; every section below is read from it. */
  workout: WorkoutDefinition
  /** Exercises that currently hold marks beyond their chosen set count. */
  hiddenMarks: readonly HiddenMark[]
}

/**
 * Everything explanatory about the page, behind one ⓘ button: the page itself
 * keeps only controls, numbers and notices. Opening it is pure presentation —
 * it dispatches nothing, so progress, storage and the rest timer are untouched.
 */
export function WorkoutInfo({ workout, hiddenMarks }: WorkoutInfoProps) {
  const ranges = workout.exercises.filter((exercise) => exercise.setOptions)

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          aria-label={INFO_BUTTON_LABEL}
          className="size-11 shrink-0 p-0"
        >
          <Info aria-hidden="true" className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{INFO_BUTTON_LABEL}</DialogTitle>
          <DialogDescription>Тренировка: {workout.title}</DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Как отмечать</h3>
            <p>
              Отмечай каждый выполненный подход. Прогресс пересчитывается автоматически.
              Вес и количество повторений можно менять прямо во время тренировки.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Прогноз окончания</h3>
            <p>
              Оценка включает оставшиеся подходы и отдых между ними по выбранным настройкам
              — отдых учитывается и при выключенном таймере. После последнего подхода отдых
              не добавляется. Сначала подход считается за 45 секунд, а после второго
              отмеченного подхода прогноз подстраивается под ваш реальный темп. Между
              отметками время убывает само, даже если вы долго ничего не отмечаете — но не
              дальше конца текущего упражнения. Если потом отметить несколько подходов
              подряд, прогноз не скачет. Время окончания указано по часам устройства; на
              паузе прогноз предполагает немедленное возобновление. Это ориентир, не точное
              обещание.
            </p>
            <h3 className="font-semibold text-foreground">Таймер отдыха</h3>
            <p>
              Таймер запускается автоматически после каждого отмеченного подхода, кроме
              последнего в тренировке. Переключатель «Таймер отдыха» выключает его совсем:
              отметки продолжают работать, но отдых и сигнал не запускаются. Длительности
              при этом сохраняются, а после включения таймер ждёт следующего подхода.
            </p>
            <p>
              Отдых между подходами — 90 с, 120 с или своё время (целое число секунд от 1
              до 3600, применяется галочкой рядом с полем или клавишей Enter). Отдельное
              поле «Между упражнениями» задаёт более длинный отдых, который запускается,
              когда отмечен последний оставшийся подход упражнения. Изменение длительности влияет только на отдых того же вида:
              идущий отдых перезапускается с новым временем, отдых на паузе остаётся на
              паузе.
            </p>
            <p>
              Круглая кнопка со стрелкой рядом с 90 с и 120 с открывает меню отдыха:
              переключатели таймера и звука, поля «Между подходами» и «Между
              упражнениями». Когда выбрано своё время, ни 90 с, ни 120 с не подсвечены.
              При прокрутке вниз таймер прилипает к верху экрана пилюлей с временем и
              кнопками паузы и пропуска.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Время тренировки</h3>
            <p>
              Часы «Время тренировки» начинают идти с первого отмеченного подхода — не с
              открытия страницы — и продолжают идти во время отдыха, пауз, с выключенным
              таймером и после перезагрузки. Когда отмечены все выбранные подходы, время
              останавливается; если снять отметку, отсчёт продолжится от того же начала.
              «Начать заново» и смена тренировки обнуляют часы.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Звуковой сигнал</h3>
            <p>
              Когда отдых заканчивается, сигнал звучит около трёх секунд и замолкает
              сам. Раньше его можно выключить кнопкой «Остановить сигнал», она
              появляется под таймером. Сигнал также замолкает, если отметить следующий
              подход, нажать «Пропустить», сменить длительность отдыха, выключить
              звук, нажать «Начать заново» или сменить тренировку.
            </p>
            <p>
              Это обычный звук на странице, а не системный будильник. Если звук на
              устройстве выключен, включён беззвучный режим, или браузер свернут либо
              экран заблокирован — браузер может приостановить воспроизведение, и сигнала
              не будет. Надёжность как у будильника телефона не гарантируется: держи
              страницу открытой и активной.
            </p>
            <p>
              Фоновый звук зависит от браузера и ОС. При блокировке экрана или сворачивании
              браузера звук может прерваться. Сначала запусти отдых нажатием.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Сброс и смена тренировки</h3>
            <p>
              «Начать заново» сбрасывает текущую тренировку, смена тренировки начинает
              выбранный день с нуля. В обоих случаях прогресс, веса, повторения, таймер и
              настройки сбрасываются; если тренировка уже идёт, сначала появится
              подтверждение.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-foreground">Хранение данных</h3>
            <p>
              Данные хранятся только в этом браузере, на сервер ничего не отправляется.
              Браузер хранит только одну, текущую тренировку. Если очистить данные
              браузера, прогресс и настройки будут удалены.
            </p>
          </section>

          {ranges.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold text-foreground">Выбор числа подходов</h3>
              <ul className="flex list-none flex-col gap-1 p-0">
                {ranges.map((exercise) => {
                  const options = exercise.setOptions!
                  return (
                    <li key={exercise.id}>
                      {exercise.name}: по плану {options[0]}–{options[options.length - 1]}{" "}
                      подхода.
                    </li>
                  )
                })}
              </ul>
              {hiddenMarks.length > 0 && (
                <ul className="flex list-none flex-col gap-1 p-0">
                  {hiddenMarks.map((entry) => (
                    <li key={entry.id}>
                      {entry.name}: отмечено подходов сверх выбранных — {entry.count}.
                    </li>
                  ))}
                </ul>
              )}
              <p>
                Если понизить число подходов, уже отмеченные сверх выбранного подходы
                перестают учитываться в прогрессе, но отметки сохраняются и снова зачтутся,
                когда вернёшь большее число подходов.
              </p>
            </section>
          )}
        </DialogBody>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="secondary" className="h-11 grow px-3 font-normal">
              Закрыть
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
