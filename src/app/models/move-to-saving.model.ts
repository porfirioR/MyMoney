import { SavingDirection } from '../enums/saving-direction.enum'
import { CategoryModel } from './category.model'

// An expense or income category whose movements go to a saving category
export interface MoveToSavingPlanModel {
  category: CategoryModel
  target: CategoryModel
  direction: SavingDirection
  // Only these movements (by id); the rest stay in the category to move them later to another saving
  movementIds?: Set<string>
}

// A saving (or a group of savings) that ended below zero: the withdrawal brought back more than was put in,
// usually because it included what the saving earned. Loading that yield leaves it at zero
export interface MissingYieldModel {
  // Name of the group, or of the category when the movements are in no group
  name: string
  categoryId: string
  // Positive: what is missing to get back to zero
  amount: number
  // Same day and description as the last withdrawal
  time: number
  memorandum: string
  groupId?: string
}

export class MoveToSavingResultModel {
  public movements = 0
  // Names of the groups that became saving groups, and of the ones that now mix savings with incomes or expenses
  public savingGroups = new Set<string>()
  public mixedGroups = new Set<string>()
}
