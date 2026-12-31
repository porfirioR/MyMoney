// File read by my-events to import movements (my-events epic #213). Keep it backwards compatible:
// a breaking change needs a new version and the matching change in the my-events importer.
export const MY_EVENTS_EXPORT_FORMAT = 'mymoney-export'
// Version 2 adds the savings: categories and movements of type 'saving'
export const MY_EVENTS_EXPORT_VERSION = 2

export type MyEventsMovementType = 'income' | 'expense' | 'saving'

// What happened in a saving movement: money put in, taken out, or what it earned (or lost) by itself
export type MyEventsSavingDirection = 'deposit' | 'withdrawal' | 'yield'

export interface MyEventsExportCategoryModel {
  id: string
  name: string
  type: MyEventsMovementType
  active: boolean
  // Only saving categories: true when the money generates interest (CDA, plazo fijo, fondo mutuo...)
  earnsInterest?: boolean
  // Only expense categories: monthly spending limit (whole guaraníes), null when there is none.
  // Optional, so the version does not change: an older my-events just ignores it
  budget?: number | null
}

export interface MyEventsExportMovementModel {
  // Firestore document id: lets my-events re-import without duplicating
  id: string
  // Local calendar date in `timezone` (YYYY-MM-DD), not UTC
  date: string
  type: MyEventsMovementType
  categoryId: string
  // Positive; the type (and the direction of savings) says whether it comes in or goes out.
  // Only a yield can be negative: the saving lost value
  amount: number
  memorandum: string
  // Only saving movements
  direction?: MyEventsSavingDirection
}

export interface MyEventsExportRelatedGroupModel {
  id: string
  name: string
  progressType: string
  totalAmount: number
  // Only the movements included in this file
  movementIds: string[]
}

export interface MyEventsExportModel {
  format: typeof MY_EVENTS_EXPORT_FORMAT
  version: typeof MY_EVENTS_EXPORT_VERSION
  exportedAt: string
  timezone: string
  currency: 'PYG'
  // The range is complete: a movement of the range missing from the file was deleted in MyMoney
  from: string
  to: string
  categories: MyEventsExportCategoryModel[]
  movements: MyEventsExportMovementModel[]
  relatedGroups: MyEventsExportRelatedGroupModel[]
}
