import { describe, expect, it } from 'vitest'
import { parse } from '../../lib/format'
import { buildCfg } from './config'
import { dailyPlan, raceDay, raceWeekRun, taperLongRunKm, taperQualityRun, testRun } from './daily'
import type { DailyPlanInput, DayContext, DayPlan, PaceZones, PlanConfig } from './types'

type ConfigInput = Parameters<typeof buildCfg>[0]

const ZONES: PaceZones = { mp: 300, e1: 360, e2: 390, t: 280, i: 270, r: 260 }

// Race on Sunday 2027-06-13. Roles: Mon rest, Tue q1, Wed easy, Thu q2, Fri str, Sat easy, Sun long.
const raceConfig = (overrides: Partial<ConfigInput> = {}): PlanConfig =>
  buildCfg({
    type: 'race',
    start: '2026-10-19',
    race: '2027-06-13',
    weeks: 12,
    cur: 50,
    peak: 80,
    cap: 32,
    rest: [0],
    lg: 6,
    str: 2,
    q: 2,
    tp: 3,
    ...overrides,
  })

const threeWeekTaper = raceConfig()
const fourWeekTaper = raceConfig({ tp: 4 })

const day = (date: string, overrides: Partial<DailyPlanInput> = {}): DailyPlanInput => ({
  date: parse(date),
  today: parse('2026-10-19'),
  start: parse('2026-10-19'),
  race: '2027-06-13',
  config: threeWeekTaper,
  raceDistance: 42.195,
  goal: 12600,
  goalTime: 12600,
  zones: ZONES,
  weekFactor: 1,
  adaptationFactor: 1,
  withoutAdaptation: false,
  ...overrides,
})

const context = (overrides: Partial<DayContext> = {}): DayContext => ({
  config: fourWeekTaper,
  weeksToRace: 2,
  zones: ZONES,
  raceDistance: 42.195,
  goal: 12600,
  goalTime: 12600,
  volume: 48,
  strength: '',
  ...overrides,
})

// Race pace 4:30/km, marathon pace 5:00/km.
const TEN_K = { raceDistance: 10, goalTime: 2700 }

describe('Renntag', () => {
  // `goal` stays the marathon goal, so shorter races must take their target from `goalTime`.
  const races: Array<[string, { raceDistance: number; goalTime: number }, DayPlan]> = [
    [
      'Marathon',
      { raceDistance: 42.195, goalTime: 12600 },
      {
        t: 'race',
        lab: 'MARATHON',
        km: 42.2,
        d: 'Renntag! Ziel 3:30:00 (4:59/km). Erste 10 km kontrolliert bei ca. 5:05/km.',
      },
    ],
    [
      'Halbmarathon',
      { raceDistance: 21.0975, goalTime: 6120 },
      {
        t: 'race',
        lab: 'HALBMARATHON',
        km: 21.1,
        d: 'Renntag! Ziel 1:42:00 (4:50/km). Erste 3 km kontrolliert bei ca. 4:56/km.',
      },
    ],
    [
      '10 km',
      TEN_K,
      {
        t: 'race',
        lab: '10 KM',
        km: 10,
        d: 'Renntag! Ziel 0:45:00 (4:30/km). Erste 1–2 km nicht schneller als Zielpace, ab Km 3 dranbleiben.',
      },
    ],
    [
      '5 km',
      { raceDistance: 5, goalTime: 1260 },
      {
        t: 'race',
        lab: '5 KM',
        km: 5,
        d: 'Renntag! Ziel 0:21:00 (4:12/km). Erste 1–2 km nicht schneller als Zielpace, ab Km 3 dranbleiben.',
      },
    ],
  ]

  it.each(races)('raceDay beschreibt den Renntag: %s', (_name, race, expected) => {
    expect(raceDay({ ...race, goal: 12600 })).toEqual(expected)
  })

  it.each(races)('dailyPlan liefert am Renntag: %s', (_name, race, expected) => {
    expect(dailyPlan(day('2027-06-13', race))).toEqual(expected)
  })

  it('raceDay nimmt beim Marathon die Marathon-Zielzeit', () => {
    expect(raceDay({ raceDistance: 42.195, goal: 12600, goalTime: 9999 }).d).toContain(
      'Ziel 3:30:00 (4:59/km)',
    )
  })
})

describe('Taper-Longruns', () => {
  // Distances for a 32 km longest run, listed for 1, 2, … weeks before race week.
  // The configured taper weeks include race week, so one taper week has no fixed long run.
  const tapers: Array<[number, number[]]> = [
    [1, []],
    [2, [18]],
    [3, [14, 21]],
    [4, [13, 17, 23]],
  ]
  // Sundays 1 to 4 weeks before race week.
  const sundays = ['2027-06-06', '2027-05-30', '2027-05-23', '2027-05-16']

  it.each(tapers)('taperLongRunKm liefert die festen Distanzen bei Taper-Wochen: %i', (tp, kms) => {
    const config = raceConfig({ tp })
    expect(config.tl).toEqual(kms)
    expect(kms.map((_, index) => taperLongRunKm(config, index + 1))).toEqual(kms)
  })

  it.each(tapers)(
    'taperLongRunKm liefert null in der Rennwoche und vor dem Taper bei Taper-Wochen: %i',
    (tp, kms) => {
      const config = raceConfig({ tp })
      expect(taperLongRunKm(config, 0)).toBeNull()
      expect(taperLongRunKm(config, kms.length + 1)).toBeNull()
    },
  )

  it('taperLongRunKm liefert null, wenn für eine Taper-Woche keine Distanz hinterlegt ist', () => {
    // Plans saved without `tv` count race week on top, so week 3 is taper without a distance.
    const config: PlanConfig = { ...threeWeekTaper, tv: undefined }
    expect(taperLongRunKm(config, 2)).toBe(21)
    expect(taperLongRunKm(config, 3)).toBeNull()
  })

  it.each(tapers)('dailyPlan übernimmt die festen Distanzen bei Taper-Wochen: %i', (tp, kms) => {
    const config = raceConfig({ tp })
    const plans = kms.map((_, index) => dailyPlan(day(sundays[index], { config })))
    expect(plans).toEqual(
      kms.map((km) => ({ t: 'long', lab: 'Longrun', km, d: `${km} km @ 6:00–6:30` })),
    )
  })

  it.each(tapers)(
    'dailyPlan plant vor dem Taper noch den vollen Longrun bei Taper-Wochen: %i',
    (tp, kms) => {
      const plan = dailyPlan(day(sundays[kms.length], { config: raceConfig({ tp }) }))
      expect(plan).toMatchObject({ t: 'long', km: 32 })
    },
  )
})

describe('Qualität im Taper', () => {
  const quality = (lab: string, km: number, text: string): DayPlan => ({
    t: 'q',
    lab,
    km,
    str: '',
    d: `${km} km gesamt: ${text}`,
  })
  const strides = (km: number): DayPlan => ({
    t: 'easy',
    lab: 'Locker',
    km,
    str: '',
    d: `${km} km locker @ 6:00–6:30 /km + Steigerungsläufe`,
  })

  it('taperQualityRun plant für kürzere Rennen ab drei Wochen vorher 4 × 1000 m Racepace', () => {
    expect(taperQualityRun(context({ ...TEN_K, weeksToRace: 3 }), 'q1', 9)).toEqual(
      quality('Racepace', 9, '4 × 1000 m @ 4:30 (2 min Pause)'),
    )
  })

  it.each([2, 1])(
    'taperQualityRun plant für kürzere Rennen 3 × 1000 m Racepace, Wochen vorher: %i',
    (weeksToRace) => {
      expect(taperQualityRun(context({ ...TEN_K, weeksToRace }), 'q1', 7)).toEqual(
        quality('Racepace', 7, '3 × 1000 m @ 4:30 (2 min Pause)'),
      )
    },
  )

  it('taperQualityRun plant für den Marathon ab drei Wochen vorher 10 km Marathontempo', () => {
    expect(taperQualityRun(context({ weeksToRace: 3 }), 'q1', 12)).toEqual(
      quality('MRT', 12, '10 km @ 5:00'),
    )
  })

  it.each([2, 1])(
    'taperQualityRun plant für den Marathon 8 km Marathontempo, Wochen vorher: %i',
    (weeksToRace) => {
      expect(taperQualityRun(context({ weeksToRace }), 'q1', 10)).toEqual(
        quality('MRT', 10, '8 km @ 5:00'),
      )
    },
  )

  it('taperQualityRun trennt kürzere Rennen und Marathon bei 30 km', () => {
    expect(taperQualityRun(context({ raceDistance: 29.9 }), 'q1', 10).lab).toBe('Racepace')
    expect(taperQualityRun(context({ raceDistance: 30 }), 'q1', 10).lab).toBe('MRT')
  })

  it.each([
    ['Marathon', {}],
    ['10 km', TEN_K],
  ])('taperQualityRun plant als zweite Einheit Schärfe: %s', (_name, race) => {
    for (const weeksToRace of [3, 2, 1]) {
      // Interval pace 4:20 differs from the race pace here.
      const ctx = context({ ...race, weeksToRace, zones: { ...ZONES, i: 260 } })
      expect(taperQualityRun(ctx, 'q2', 8)).toEqual(quality('Schärfe', 8, '5 × 1000 m @ 4:20'))
    }
  })

  it('taperQualityRun plant in der Rennwoche des Marathons Aktivierung im Marathontempo', () => {
    expect(taperQualityRun(context({ weeksToRace: 0 }), 'q1', 4)).toEqual(
      quality('Aktivierung', 4, '3 × 2 min @ 5:00'),
    )
  })

  it('taperQualityRun plant in der Rennwoche kürzerer Rennen Aktivierung mit Racepace', () => {
    expect(taperQualityRun(context({ ...TEN_K, weeksToRace: 0 }), 'q1', 4)).toEqual(
      quality('Aktivierung', 4, '3 × 2 min @ 4:30'),
    )
  })

  it('taperQualityRun plant in der Rennwoche als zweite Einheit lockere Steigerungsläufe', () => {
    expect(taperQualityRun(context({ weeksToRace: 0 }), 'q2', 4)).toEqual(strides(4))
    expect(taperQualityRun(context({ ...TEN_K, weeksToRace: 0 }), 'q2', 4)).toEqual(strides(4))
  })

  it('taperQualityRun übernimmt den Kraft-Hinweis', () => {
    const strength = 'Kraft'
    expect(taperQualityRun(context({ strength }), 'q1', 8).str).toBe(strength)
    expect(taperQualityRun(context({ strength, weeksToRace: 0 }), 'q2', 4).str).toBe(strength)
  })

  it('dailyPlan plant im Taper für den Marathon MRT, Schärfe und Aktivierung', () => {
    const plan = (date: string) => dailyPlan(day(date, { config: fourWeekTaper }))
    // Known behaviour: the quality share can exceed the total distance of the day.
    expect(plan('2027-05-18')).toEqual(quality('MRT', 9, '10 km @ 5:00'))
    expect(plan('2027-05-20')).toEqual(quality('Schärfe', 9, '5 × 1000 m @ 4:30'))
    expect(plan('2027-05-25')).toEqual(quality('MRT', 7, '8 km @ 5:00'))
    expect(plan('2027-06-01')).toEqual(quality('MRT', 5, '8 km @ 5:00'))
    expect(plan('2027-06-08')).toEqual(quality('Aktivierung', 4, '3 × 2 min @ 5:00'))
    expect(plan('2027-06-10')).toEqual(strides(4))
  })

  it('dailyPlan plant im Taper für 10 km Racepace, Schärfe und Aktivierung', () => {
    const plan = (date: string) => dailyPlan(day(date, { ...TEN_K, config: fourWeekTaper }))
    expect(plan('2027-05-18')).toEqual(quality('Racepace', 9, '4 × 1000 m @ 4:30 (2 min Pause)'))
    expect(plan('2027-05-20')).toEqual(quality('Schärfe', 9, '5 × 1000 m @ 4:30'))
    expect(plan('2027-05-25')).toEqual(quality('Racepace', 7, '3 × 1000 m @ 4:30 (2 min Pause)'))
    expect(plan('2027-06-01')).toEqual(quality('Racepace', 5, '3 × 1000 m @ 4:30 (2 min Pause)'))
    expect(plan('2027-06-08')).toEqual(quality('Aktivierung', 4, '3 × 2 min @ 4:30'))
    expect(plan('2027-06-10')).toEqual(strides(4))
  })
})

describe('Testlauf', () => {
  const testPlan = (testKm: number, target: string): DayPlan => ({
    t: 'race',
    lab: 'Testlauf',
    km: testKm + 5,
    d: `Testwettkampf ${testKm} km (Ziel ca. ${target}) plus Ein-/Auslaufen. Ergebnis unter „Leistung“ eintragen – danach passen sich alle Paces an.`,
  })
  const distances: Array<[number, DayPlan]> = [
    [42.195, testPlan(10, '0:45:39')],
    [15, testPlan(10, '0:45:39')],
    [14.9, testPlan(5, '0:21:54')],
    [10, testPlan(5, '0:21:54')],
  ]

  it.each(distances)(
    'testRun wählt die Testdistanz bei Renndistanz %d km',
    (raceDistance, plan) => {
      expect(testRun(context({ raceDistance, weeksToRace: 16 }))).toEqual(plan)
    },
  )

  it.each(distances)(
    'dailyPlan ersetzt den Longrun der Testwoche bei Renndistanz %d km',
    (raceDistance, plan) => {
      expect(threeWeekTaper.test).toBe(16)
      expect(dailyPlan(day('2027-02-21', { raceDistance }))).toEqual(plan)
    },
  )

  it('dailyPlan plant in den Wochen neben der Testwoche einen Longrun', () => {
    expect(dailyPlan(day('2027-02-14'))).toMatchObject({ t: 'long', lab: 'Longrun' })
    expect(dailyPlan(day('2027-02-28'))).toMatchObject({ t: 'long', lab: 'Longrun' })
  })
})

describe('Longrun-Tag in der Rennwoche', () => {
  const strides = (km: number): DayPlan => ({
    t: 'easy',
    lab: 'Locker',
    km,
    str: '',
    d: `${km} km locker @ 6:00–6:30 /km + Steigerungsläufe`,
  })

  // [weekly volume, km]: 15 % of the volume, at least 4 and at most 8 km.
  it.each([
    [10, 4],
    [29, 4],
    [30, 5],
    [40, 6],
    [49, 7],
    [50, 8],
    [70, 8],
  ])('raceWeekRun plant bei %i km Wochenumfang %i km', (volume, km) => {
    expect(raceWeekRun(context({ weeksToRace: 0, volume }))).toEqual(strides(km))
  })

  it('raceWeekRun übernimmt den Kraft-Hinweis', () => {
    expect(raceWeekRun(context({ weeksToRace: 0, strength: 'Kraft' })).str).toBe('Kraft')
  })

  // Long run on Saturday, race on Sunday; race week volumes 8, 30 and 49 km × week factor.
  it.each([
    ['Untergrenze', { cur: 15, peak: 20, cap: 10 }, 1, 4],
    ['15 % des Umfangs', {}, 1, 5],
    ['Obergrenze', { cur: 80, peak: 130, cap: 34 }, 1.3, 8],
  ])('dailyPlan plant am Samstag vor dem Rennen: %s', (_name, overrides, weekFactor, km) => {
    const config = raceConfig({ lg: 5, ...overrides })
    expect(config.roles[5]).toBe('long')
    expect(dailyPlan(day('2027-06-12', { config, weekFactor }))).toEqual(strides(km))
  })
})
