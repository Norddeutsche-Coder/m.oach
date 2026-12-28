import { addD, iso } from '../../lib/format'
import type { Adaptation, AdaptationInput } from './types'

/** Volume factor for the next 14 days, derived from load and volume of the last 14 days. */
export function planAdaptation(input: AdaptationInput): Adaptation {
  let planned = 0
  let actual = 0
  let sessions = 0
  const efforts: number[] = []

  for (let daysAgo = 1; daysAgo <= 14; daysAgo++) {
    const date = addD(input.today, -daysAgo)
    if (date < input.start) break
    planned += input.plannedDay(date)?.km || 0
    const entry = input.log[iso(date)]
    if (!entry?.done) continue
    sessions++
    actual += Number(entry.km) || 0
    if (entry.rpe && daysAgo <= 7) efforts.push(Number(entry.rpe))
  }

  if (sessions < 3 || planned < 20) {
    return {
      f: 1,
      msg: 'Noch zu wenig Daten – trage mindestens 3 Läufe ein, dann passt sich der Plan an.',
    }
  }

  const completion = actual / planned
  const percent = Math.round(completion * 100)
  const effort = efforts.length ? efforts.reduce((a, b) => a + b) / efforts.length : 0
  if (effort >= 8) {
    return {
      f: 0.85,
      msg: `Hohe Belastung (RPE Ø ${effort.toFixed(1)}) → Umfang der nächsten 14 Tage −15 %.`,
    }
  }
  if (completion < 0.8) {
    return {
      f: 0.9,
      msg: `Nur ${percent} % des Plan-Umfangs der letzten 14 Tage geschafft → nächste 14 Tage −10 %.`,
    }
  }
  return {
    f: 1,
    msg: `Plan wird gut umgesetzt (${percent} % Umfang) – keine Anpassung nötig.`,
  }
}
