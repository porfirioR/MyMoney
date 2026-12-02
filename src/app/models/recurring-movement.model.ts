import { CategoryType } from '../enums/category-type.enum'
import { IconType } from '../enums/icon-type.enum'
import { SavingDirection } from '../enums/saving-direction.enum'

// A movement that repeats every month (rent, salary, internet...). The app reminds it and the user loads it,
// reviewing the amount first: it never creates movements by itself.
// Stored in movements/{email}/recurring, next to the movements of the user
export interface RecurringMovementModel {
  id?: string
  type: CategoryType
  categoryId: string
  icon: IconType
  memorandum: string
  // Positive; the amount of the next months (the loaded movements keep the amount they had)
  amount: number
  // Only saving movements
  direction?: SavingDirection
  // Day of the month (1 to 31); months without that day use their last day
  day: number
  // Paused ones are not reminded
  active: boolean
  // Groups (related movements) that each loaded movement joins
  relatedIds: string[]
  // Months the user said "not this month", as 'YYYY-MM'
  skippedMonths: string[]
  // Months before this one are never reminded
  createdAt: number
}

// One row of the "load" dialog: the amount can be changed before loading
export interface RecurringToLoadModel {
  recurring: RecurringMovementModel
  amount: number
  selected: boolean
}
