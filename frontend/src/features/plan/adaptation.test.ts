import { afterEach, describe, expect, it, vi } from 'vitest'
import { addD, iso, parse } from '../../lib/format'
import { planAdaptation } from './adaptation'
import type { AdaptationInput, AdaptationLogEntry } from './types'

const TODAY = parse('2026-11-20')
const START = parse('2026-10-19')

const NOT_ENOUGH_DATA = {
  f: 1,
  msg: 'Noch zu wenig Daten – trage mindestens 3 Läufe ein, dann passt sich der Plan an.',
}
const highLoad = (rpe: string) => ({
  f: 0.85,
  msg: `Hohe Belastung (RPE Ø ${rpe}) → Umfang der nächsten 14 Tage \u221215 %.`,
})
const lowVolume = (percent: number) => ({
  f: 0.9,
  msg: `Nur ${percent} % des Plan-Umfangs der letzten 14 Tage geschafft → nächste 14 Tage \u221210 %.`,
})
const onTrack = (percent: number) => ({
  f: 1,
  msg: `Plan wird gut umgesetzt (${percent} % Umfang) – keine Anpassung nötig.`,
})

/** Keys are days before today: 1 is yesterday, 0 is today. */
type ByDaysAgo<T> = Record<number, T>

const run = (
  km?: AdaptationLogEntry['km'],
  rpe?: AdaptationLogEntry['rpe'],
): AdaptationLogEntry => ({
  done: true,
  ...(km === undefined ? {} : { km }),
  ...(rpe === undefined ? {} : { rpe }),
})

const input = (
  planned: ByDaysAgo<number>,
  entries: ByDaysAgo<AdaptationLogEntry | undefined>,
  { today = TODAY, start = START }: Partial<Pick<AdaptationInput, 'today' | 'start'>> = {},
): AdaptationInput => {
  const byDate = <T>(values: ByDaysAgo<T>): Record<string, T> =>
    Object.fromEntries(
      Object.entries(values).map(([daysAgo, value]) => [iso(addD(today, -Number(daysAgo))), value]),
    )
  const plannedKm = byDate(planned)
  return {
    today,
    start,
    log: byDate(entries),
    plannedDay: (date) => (iso(date) in plannedKm ? { km: plannedKm[iso(date)] } : null),
  }
}

// 100 planned km on four days, so that kilometres run equal the percentage.
const PLANNED_100: ByDaysAgo<number> = { 2: 25, 4: 25, 6: 25, 9: 25 }

afterEach(() => {
  vi.useRealTimers()
})

describe('planAdaptation: Mindestdaten', () => {
  it('passt mit 2 Einheiten nicht an', () => {
    expect(planAdaptation(input(PLANNED_100, { 2: run(10), 4: run(10) }))).toEqual(NOT_ENOUGH_DATA)
  })

  it('wertet ab 3 Einheiten aus', () => {
    expect(planAdaptation(input(PLANNED_100, { 2: run(10), 4: run(10), 6: run(10) }))).toEqual(
      lowVolume(30),
    )
  })

  it('passt bei 19,9 geplanten km nicht an', () => {
    const entries = { 2: run(1), 4: run(1), 6: run(1) }
    expect(planAdaptation(input({ 2: 10, 4: 9.9 }, entries))).toEqual(NOT_ENOUGH_DATA)
  })

  it('wertet ab 20 geplanten km aus', () => {
    const entries = { 2: run(1), 4: run(1), 6: run(1) }
    expect(planAdaptation(input({ 2: 10, 4: 10 }, entries))).toEqual(lowVolume(15))
  })

  it('meldet zu wenig Daten auch bei hohem RPE', () => {
    expect(planAdaptation(input(PLANNED_100, { 2: run(10, 10), 4: run(10, 10) }))).toEqual(
      NOT_ENOUGH_DATA,
    )
    expect(
      planAdaptation(input({ 2: 10 }, { 2: run(10, 10), 4: run(10, 10), 6: run(10, 10) })),
    ).toEqual(NOT_ENOUGH_DATA)
  })

  it('kommt mit leerem Log und Tagen ohne Plan zurecht', () => {
    expect(planAdaptation(input({}, {}))).toEqual(NOT_ENOUGH_DATA)
  })

  it('zählt Ruhetage mit 0 geplanten km als 0', () => {
    const entries = { 2: run(30), 4: run(30), 6: run(30) }
    expect(planAdaptation(input({ ...PLANNED_100, 1: 0, 3: 0 }, entries))).toEqual(onTrack(90))
  })
})

describe('planAdaptation: RPE-Regel', () => {
  it('reduziert bei RPE-Schnitt 7,9 nicht', () => {
    const entries = { 2: run(30, 7.9), 4: run(30, 7.9), 6: run(30, 7.9) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(onTrack(90))
  })

  it('reduziert ab RPE-Schnitt 8,0 um 15 %', () => {
    const entries = { 2: run(30, 7.5), 4: run(30, 8), 6: run(30, 8.5) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('8.0'))
  })

  it('rundet den RPE-Schnitt im Text auf eine Nachkommastelle', () => {
    const entries = { 2: run(30, 8), 4: run(30, 9), 6: run(30, 9) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('8.7'))
  })

  it('hat Vorrang vor der Umfangsregel', () => {
    const entries = { 2: run(10, 9), 4: run(10, 9), 6: run(10, 9) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('9.0'))
  })

  it('zählt den RPE von vor 7 Tagen, aber nicht den von vor 8 Tagen', () => {
    const others = { 2: run(30), 4: run(30) }
    expect(planAdaptation(input(PLANNED_100, { ...others, 7: run(30, 9) }))).toEqual(
      highLoad('9.0'),
    )
    expect(planAdaptation(input(PLANNED_100, { ...others, 8: run(30, 9) }))).toEqual(onTrack(90))
  })

  it('zählt den RPE von gestern, aber nicht den von heute', () => {
    const others = { 2: run(30), 4: run(30), 6: run(30) }
    expect(planAdaptation(input(PLANNED_100, { ...others, 1: run(0, 9) }))).toEqual(highLoad('9.0'))
    expect(planAdaptation(input(PLANNED_100, { ...others, 0: run(0, 9) }))).toEqual(onTrack(90))
  })

  it('lässt Einheiten ohne RPE beim Schnitt weg', () => {
    const entries = { 2: run(30, 8), 4: run(30), 6: run(30) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('8.0'))
  })
})

describe('planAdaptation: Umfangsregel', () => {
  it('reduziert bei 79 % Umfang um 10 %', () => {
    const entries = { 2: run(25), 4: run(25), 6: run(29) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(lowVolume(79))
  })

  it('reduziert bei 80 % Umfang nicht', () => {
    const entries = { 2: run(25), 4: run(25), 6: run(30) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(onTrack(80))
  })

  it('entscheidet nach dem ungerundeten Umfang', () => {
    const entries = { 2: run(25), 4: run(25), 6: run(29.75) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(lowVolume(80))
  })

  it('reduziert bei mehr als 100 % Umfang nicht', () => {
    const entries = { 2: run(40), 4: run(40), 6: run(40) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(onTrack(120))
  })
})

describe('planAdaptation: Zeitfenster', () => {
  const runs70 = { 2: run(20), 4: run(20), 6: run(30) }

  it.each([1, 14])('zählt gelaufene km von vor %i Tag(en)', (daysAgo) => {
    expect(planAdaptation(input(PLANNED_100, { ...runs70, [daysAgo]: run(20) }))).toEqual(
      onTrack(90),
    )
  })

  it.each([0, 15, -1])('zählt gelaufene km von vor %i Tagen nicht', (daysAgo) => {
    expect(planAdaptation(input(PLANNED_100, { ...runs70, [daysAgo]: run(20) }))).toEqual(
      lowVolume(70),
    )
  })

  it.each([1, 14])('zählt geplante km von vor %i Tag(en)', (daysAgo) => {
    expect(planAdaptation(input({ ...PLANNED_100, [daysAgo]: 40 }, runs70))).toEqual(lowVolume(50))
  })

  it.each([0, 15, -1])('zählt geplante km von vor %i Tagen nicht', (daysAgo) => {
    expect(planAdaptation(input({ ...PLANNED_100, [daysAgo]: 40 }, runs70))).toEqual(lowVolume(70))
  })

  it('zählt Einheiten nur innerhalb der 14 Tage', () => {
    const two = { 2: run(40), 4: run(40) }
    expect(planAdaptation(input(PLANNED_100, { ...two, 0: run(10), 15: run(10) }))).toEqual(
      NOT_ENOUGH_DATA,
    )
    expect(planAdaptation(input(PLANNED_100, { ...two, 14: run(10) }))).toEqual(onTrack(90))
  })

  it('hält die Ränder über die Zeitumstellung Ende Oktober ein', () => {
    // The window 2026-10-22 to 2026-11-04 spans the EU (10-25) and US (11-01) changes.
    const today = parse('2026-11-05')
    const start = parse('2026-10-01')
    const result = (entries: ByDaysAgo<AdaptationLogEntry>) =>
      planAdaptation(input(PLANNED_100, { ...runs70, ...entries }, { today, start }))
    expect(result({ 1: run(20) })).toEqual(onTrack(90))
    expect(result({ 14: run(20) })).toEqual(onTrack(90))
    expect(result({ 15: run(20) })).toEqual(lowVolume(70))
    expect(result({ 0: run(20) })).toEqual(lowVolume(70))

    // One week after the EU change: 7 days ago is 2026-10-24, 8 days ago is 2026-10-23.
    const weekEdge = (daysAgo: number) =>
      planAdaptation(
        input(
          PLANNED_100,
          { 2: run(45), 4: run(45), [daysAgo]: run(0, 9) },
          { today: parse('2026-10-31'), start },
        ),
      )
    expect(weekEdge(7)).toEqual(highLoad('9.0'))
    expect(weekEdge(8)).toEqual(onTrack(90))
  })
})

describe('planAdaptation: Planstart', () => {
  const start = addD(TODAY, -6)

  it('zählt geplante km vor dem Start nicht, am Starttag schon', () => {
    const entries = { 1: run(10), 2: run(10), 4: run(10) }
    // Counted: 25 + 25 on days 2 and 4, plus the start day 6.
    expect(planAdaptation(input({ 2: 25, 4: 25, 7: 50 }, entries, { start }))).toEqual(
      lowVolume(60),
    )
    expect(planAdaptation(input({ 2: 25, 4: 25, 6: 50 }, entries, { start }))).toEqual(
      lowVolume(30),
    )
  })

  it('zählt gelaufene km und Einheiten vor dem Start nicht, am Starttag schon', () => {
    const planned = { 2: 25, 4: 25 }
    const two = { 2: run(20), 4: run(20) }
    expect(planAdaptation(input(planned, { ...two, 7: run(5) }, { start }))).toEqual(
      NOT_ENOUGH_DATA,
    )
    expect(planAdaptation(input(planned, { ...two, 6: run(5) }, { start }))).toEqual(onTrack(90))
  })

  it('zählt den RPE vor dem Start nicht, am Starttag schon', () => {
    const planned = { 2: 25, 4: 25 }
    const three = { 1: run(5), 2: run(20), 4: run(20) }
    expect(planAdaptation(input(planned, { ...three, 7: run(0, 10) }, { start }))).toEqual(
      onTrack(90),
    )
    expect(planAdaptation(input(planned, { ...three, 6: run(0, 10) }, { start }))).toEqual(
      highLoad('10.0'),
    )
  })

  it('meldet am Starttag und vor dem Start zu wenig Daten', () => {
    const entries = { 2: run(30, 9), 4: run(30, 9), 6: run(30, 9) }
    expect(planAdaptation(input(PLANNED_100, entries, { start: TODAY }))).toEqual(NOT_ENOUGH_DATA)
    expect(planAdaptation(input(PLANNED_100, entries, { start: addD(TODAY, 10) }))).toEqual(
      NOT_ENOUGH_DATA,
    )
  })
})

describe('planAdaptation: Log-Einträge', () => {
  it('ignoriert nicht erledigte Einträge bei Anzahl, km und RPE', () => {
    const two = { 2: run(20), 4: run(20) }
    const open = { km: 50, rpe: 10 }
    expect(
      planAdaptation(input(PLANNED_100, { ...two, 5: { done: false, ...open }, 6: open })),
    ).toEqual(NOT_ENOUGH_DATA)
    expect(
      planAdaptation(
        input(PLANNED_100, { ...two, 3: run(30), 5: { done: false, ...open }, 6: open }),
      ),
    ).toEqual(lowVolume(70))
  })

  it('kommt mit undefined als Eintrag zurecht', () => {
    const entries = { 2: run(30), 4: run(30), 5: undefined, 6: run(30) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(onTrack(90))
  })

  it('zählt eine Einheit ohne km mit 0 km', () => {
    expect(planAdaptation(input(PLANNED_100, { 2: run(45), 4: run(45), 6: run() }))).toEqual(
      onTrack(90),
    )
  })

  it('addiert km aus Zahlen-Strings', () => {
    const entries = { 2: run('25'), 4: run('25.5'), 6: run(29.5) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(onTrack(80))
  })

  it('mittelt RPE aus Zahlen-Strings', () => {
    const entries = { 2: run(30, '7.5'), 4: run(30, '8'), 6: run(30, 8.5) }
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('8.0'))
  })
})

describe('planAdaptation: reine Funktion', () => {
  const entries = { 2: run(30, 9), 4: run(30, '8'), 6: run('30', 7) }

  it.each(['2020-02-29', '2031-07-01'])('hängt nicht von der Systemzeit ab (%s)', (now) => {
    vi.useFakeTimers()
    vi.setSystemTime(parse(now))
    expect(planAdaptation(input(PLANNED_100, entries))).toEqual(highLoad('8.0'))
  })

  it('verändert die Eingabe nicht', () => {
    const given = input(PLANNED_100, entries)
    const { today, start, log } = given
    const before = structuredClone({ today, start, log })
    planAdaptation(given)
    expect({ today: given.today, start: given.start, log: given.log }).toEqual(before)
  })
})
