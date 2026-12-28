import { MovementModel } from '../models/movement.model';
import { HelperService } from './helper.service';

export type ComparisonKind = 'up' | 'down' | 'same'

// How the change is said in words, from "a bit more" to "3 times more"
export type ComparisonWord = 'same' | 'up-little' | 'up-quite' | 'almost-double' | 'double' | 'times'
  | 'down-little' | 'down-quite' | 'less-half'

// How a period went against the previous one, ready to be said in words
export interface ComparisonModel {
  kind: ComparisonKind
  word: ComparisonWord
  // Only for 'times': "3 veces más"
  times: number
  previous: number
  current: number
  // Good news (spending less, earning or saving more) or bad news; nothing when it is about the same
  good?: boolean
}

// The period compared with. While the current month (or year) is still running,
// the previous one is cut at the same day, so a half month is not compared with a whole one
export interface PreviousPeriodModel {
  start: number
  end: number
  partial: boolean
  // The first 7 days of a month (or year) say nothing yet
  tooEarly: boolean
  // First and last day counted of the previous period
  date: Date
  cutDate: Date
}

export class ComparisonHelper {
  // Smaller differences are "about the same"
  private static readonly minChange = 0.05
  private static readonly earlyDays = 7

  // Nothing before (or a net withdrawal) gives no comparison: "infinitely more" says nothing
  static compare(current: number, previous: number, type: string): ComparisonModel | undefined {
    if (previous <= 0) { return undefined }
    const ratio = current / previous
    const base = { times: 0, previous, current }
    if (Math.abs(ratio - 1) < ComparisonHelper.minChange) {
      return { ...base, kind: 'same', word: 'same' }
    }
    const up = ratio > 1
    // Spending more is bad; earning or saving more is good
    const good = HelperService.isExpense(type) ? !up : up
    if (!up) {
      const word: ComparisonWord = ratio >= 0.85 ? 'down-little' : ratio >= 0.5 ? 'down-quite' : 'less-half'
      return { ...base, kind: 'down', word, good }
    }
    if (ratio >= 2.5) {
      return { ...base, kind: 'up', word: 'times', times: Math.round(ratio), good }
    }
    const word: ComparisonWord = ratio <= 1.15 ? 'up-little' : ratio <= 1.5 ? 'up-quite' : ratio < 1.9 ? 'almost-double' : 'double'
    return { ...base, kind: 'up', word, good }
  }

  // "A bit more" or "a bit less" is a normal variation, not news
  static isBigChange(comparison: ComparisonModel): boolean {
    return !['same', 'up-little', 'down-little'].includes(comparison.word)
  }

  // The category that explains the change the most: the one that went up the most when the total went up
  static cause(current: Map<string, number>, previous: Map<string, number>, kind: ComparisonKind): string | undefined {
    if (kind === 'same') { return undefined }
    let cause: string | undefined
    let biggest = 0
    new Set([...current.keys(), ...previous.keys()]).forEach(id => {
      const difference = (current.get(id) ?? 0) - (previous.get(id) ?? 0)
      const change = kind === 'up' ? difference : -difference
      if (change > biggest) {
        biggest = change
        cause = id
      }
    })
    return cause
  }

  // month: 0 = January. January compares with December of the year before
  static previousMonth(year: number, month: number, now = new Date()): PreviousPeriodModel {
    const date = new Date(year, month - 1, 1)
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    const partial = year === now.getFullYear() && month === now.getMonth()
    const cutDate = new Date(date.getFullYear(), date.getMonth(), partial ? Math.min(now.getDate(), lastDay) : lastDay, 23, 59, 59)
    const tooEarly = partial && now.getDate() <= ComparisonHelper.earlyDays
    return { start: date.getTime(), end: cutDate.getTime(), partial, tooEarly, date, cutDate }
  }

  static previousYear(year: number, now = new Date()): PreviousPeriodModel {
    const date = new Date(year - 1, 0, 1)
    const partial = year === now.getFullYear()
    // February 29 of a leap year is cut at February 28 of the year before
    const lastDay = new Date(year - 1, now.getMonth() + 1, 0).getDate()
    const cutDate = partial
      ? new Date(year - 1, now.getMonth(), Math.min(now.getDate(), lastDay), 23, 59, 59)
      : new Date(year - 1, 11, 31, 23, 59, 59)
    const tooEarly = partial && now.getMonth() === 0 && now.getDate() <= ComparisonHelper.earlyDays
    return { start: date.getTime(), end: cutDate.getTime(), partial, tooEarly, date, cutDate }
  }

  // Amount of each category: incomes and expenses positive, savings with their effect on the balance
  static totalsByCategory(movements: MovementModel[]): Map<string, number> {
    const totals = new Map<string, number>()
    movements.forEach(x => totals.set(x.categoryId, (totals.get(x.categoryId) ?? 0) + ComparisonHelper.amount(x)))
    return totals
  }

  static total(movements: MovementModel[], type: string): number {
    return HelperService.isSaving(type)
      ? HelperService.getSavingTotals(movements).saved
      : movements.reduce((total, x) => total + x.amount, 0)
  }

  static amount(movement: MovementModel): number {
    return HelperService.isSaving(movement.type) ? HelperService.getSavingEffect(movement) : movement.amount
  }

  // Rounded for a sentence: "17 millones", "741 mil"; the exact amount is in the list
  static rounded(amount: number, locale: string): string {
    return new Intl.NumberFormat(locale, { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1 }).format(amount)
  }

  static capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1)
  }

  // "noviembre" / "November", or "nov" / "Nov"
  static monthName(date: Date, language: string, short = false): string {
    return new Intl.DateTimeFormat(language, { month: short ? 'short' : 'long' }).format(date).replace('.', '')
  }

  // "3 dic" / "Dec 3"
  static dayName(date: Date, language: string): string {
    return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(date).replace('.', '')
  }

  // "Hasta hoy gastaste bastante más que a esta altura de noviembre, sobre todo por Viajes."
  static sentence(
    translate: (key: string, params?: object) => string,
    comparison: ComparisonModel,
    type: string,
    form: 'closed' | 'partial-month',
    current: string,
    period: string,
    cause?: string,
    amount?: string
  ): string {
    const words = translate(`compare-messages.words.${comparison.word}`, { times: comparison.times })
    const text = translate(`compare-messages.sentence.${ComparisonHelper.typeKey(type)}.${form}`, { words, current, period })
    return text + (amount ? ` (${amount})` : '') + (cause ? translate('compare-messages.because', { category: cause }) : '') + '.'
  }

  // "expense", "income" or "saving": the part of the translation keys of each type
  static typeKey(type: string): string {
    return HelperService.isSaving(type) ? 'saving' : HelperService.isExpense(type) ? 'expense' : 'income'
  }
}
