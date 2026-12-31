import {
  MY_EVENTS_EXPORT_FORMAT,
  MY_EVENTS_EXPORT_VERSION,
  MyEventsExportModel,
  MyEventsMovementType,
  MyEventsSavingDirection,
} from '../models/my-events-export.model'

// Plain data (no Angular): what the Firestore collections return
export interface MyEventsExportSource {
  categories: { id: string, name: string, type: string, active?: boolean, earnsInterest?: boolean, budget?: number | null }[]
  movements: { id?: string, type: string, categoryId: string, time: number, amount: number, memorandum?: string, direction?: string }[]
  relatedGroups: { id?: string, name: string, progressType?: string, totalAmount: number, related: { id: string }[] }[]
  // Inclusive range as local dates (YYYY-MM-DD)
  from: string
  to: string
  timezone: string
  exportedAt: Date
}

export class MyEventsExportHelper {
  static build(source: MyEventsExportSource): MyEventsExportModel {
    const movements = source.movements
      .filter(m => !!m.id)
      .map(m => {
        const type = MyEventsExportHelper.toType(m.type)
        const direction = type === 'saving' ? MyEventsExportHelper.toDirection(m.direction) : undefined
        return {
          id: m.id!,
          date: MyEventsExportHelper.toLocalDate(m.time),
          type,
          categoryId: m.categoryId,
          // A yield keeps its sign (negative = the saving lost value); everything else is positive
          amount: direction === 'yield' ? m.amount : Math.abs(m.amount),
          memorandum: (m.memorandum ?? '').trim(),
          // Only saving movements carry it, so incomes and expenses look like in version 1
          ...(direction ? { direction } : {}),
        }
      })
      .filter(m => m.date >= source.from && m.date <= source.to)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

    const movementIds = new Set(movements.map(m => m.id))
    const usedCategoryIds = new Set(movements.map(m => m.categoryId))

    // Active categories always; inactive ones only if they have movements in the range
    const categories = source.categories
      .filter(c => c.active !== false || usedCategoryIds.has(c.id))
      .map(c => {
        const type = MyEventsExportHelper.toType(c.type)
        return {
          id: c.id,
          name: c.name,
          type,
          active: c.active !== false,
          ...(type === 'saving' ? { earnsInterest: c.earnsInterest === true } : {}),
          // null tells my-events the limit was removed, so it does not keep an old one
          ...(type === 'expense' ? { budget: MyEventsExportHelper.toBudget(c.budget) } : {}),
        }
      })
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))

    const relatedGroups = source.relatedGroups
      .filter(g => !!g.id)
      .map(g => ({
        id: g.id!,
        name: g.name,
        progressType: g.progressType ?? '',
        totalAmount: g.totalAmount ?? 0,
        movementIds: g.related.map(r => r.id).filter(id => movementIds.has(id)),
      }))
      .filter(g => g.movementIds.length > 0)

    return {
      format: MY_EVENTS_EXPORT_FORMAT,
      version: MY_EVENTS_EXPORT_VERSION,
      exportedAt: source.exportedAt.toISOString(),
      timezone: source.timezone,
      currency: 'PYG',
      from: source.from,
      to: source.to,
      categories,
      movements,
      relatedGroups,
    }
  }

  // Local date of the browser (the user's timezone), never UTC: 23:00 of the 31st stays in that month
  static toLocalDate(value: number | Date): string {
    const date = new Date(value)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }

  // Whole guaraníes; no limit (missing, zero or negative) is null
  static toBudget(budget: number | null | undefined): number | null {
    return typeof budget === 'number' && budget > 0 ? Math.round(budget) : null
  }

  // Movements store 'Expense'/'Income'/'Saving' and categories 'expense'/'income'/'saving' (or capitalized)
  private static toType(type: string): MyEventsMovementType {
    const value = (type ?? '').toLowerCase()
    return value === 'income' ? 'income' : value === 'saving' ? 'saving' : 'expense'
  }

  // Savings created before directions existed were deposits
  private static toDirection(direction?: string): MyEventsSavingDirection {
    return direction === 'withdrawal' || direction === 'yield' ? direction : 'deposit'
  }
}
