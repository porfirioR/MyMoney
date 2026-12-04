import { Injectable } from '@angular/core';
import { CategoryType } from '../enums/category-type.enum';
import { MonthType } from '../enums/month-type.enum';
import { CategoryModel } from '../models/category.model';
import { YearMonthModel } from '../models/year-month-model';
import { ConfigurationModel } from '../models/configuration.model';
import { NumberType } from '../enums/number-type.enum';
import { RelatedMapModel } from '../models/related-map-model';
import { RelatedMovementModel } from '../models/related-movement.model';
import { RelatedMovementSummaryModel } from '../models/related-movement-summary.model';
import { RelatedProgressType } from '../enums/related-progress-type.enum';
import { MovementModel } from '../models/movement.model';
import { BudgetStatusModel } from '../models/budget-status.model';
import { UNSET_CATEGORY_ORDER } from '../constants/category.constants';
import { SavingDirection } from '../enums/saving-direction.enum';
import { SavingTotalsModel } from '../models/saving-totals.model';

@Injectable({
  providedIn: 'root'
})
export class HelperService {

constructor() { }

  // Movement types are compared case-insensitively ('Expense' and 'expense' both exist)
  public static isExpense = (type: string | undefined): boolean =>
    (type ?? '').toLowerCase() === CategoryType.expense.toLowerCase()

  public static isSaving = (type: string | undefined): boolean =>
    (type ?? '').toLowerCase() === CategoryType.saving.toLowerCase()

  // How a saving movement changes the saved balance: deposits add, withdrawals subtract, yields keep their sign
  public static getSavingEffect = (movement: { amount: number, direction?: SavingDirection }): number => {
    switch (movement.direction) {
      case SavingDirection.Withdrawal: return -Math.abs(movement.amount)
      case SavingDirection.Yield: return movement.amount
      default: return Math.abs(movement.amount)
    }
  }

  // Deposits, withdrawals and yields of the given saving movements; the other movements are ignored
  public static getSavingTotals = (movements: MovementModel[]): SavingTotalsModel => {
    const totals = new SavingTotalsModel()
    movements.filter(x => HelperService.isSaving(x.type)).forEach(x => {
      switch (x.direction) {
        case SavingDirection.Withdrawal: totals.withdrawn += Math.abs(x.amount); break
        case SavingDirection.Yield: totals.yields += x.amount; break
        default: totals.deposited += Math.abs(x.amount)
      }
    })
    return totals
  }

  // Balance of each saving category, by categoryId
  public static getSavingBalances = (movements: MovementModel[]): Map<string, number> => {
    const balances = new Map<string, number>()
    movements.filter(x => HelperService.isSaving(x.type))
      .forEach(x => balances.set(x.categoryId, (balances.get(x.categoryId) ?? 0) + HelperService.getSavingEffect(x)))
    return balances
  }

  // The eye of the main screen hides the amounts; the other screens with totals follow it
  public static readonly hideAmountsStorageKey = 'my-money.hide-amounts'

  public static readHideAmounts = (): boolean => {
    try {
      return localStorage.getItem(HelperService.hideAmountsStorageKey) === 'true'
    } catch {
      return false
    }
  }

  // Groups of savings only take saving movements, and the other groups only incomes and expenses
  public static isSavingGroup = (group: RelatedMovementModel): boolean =>
    HelperService.getRelatedProgressType(group) === RelatedProgressType.Saving

  // Groups created before progressType existed: only expenses → payments, only incomes → collections, both → balance
  public static getRelatedProgressType = (group: RelatedMovementModel): RelatedProgressType => {
    // Movements moved to savings left some groups as "payments" with only savings in them
    if (group.related.length > 0 && group.related.every(x => HelperService.isSaving(x.type))) {
      return RelatedProgressType.Saving
    }
    if (group.progressType) {
      return group.progressType
    }
    const hasExpense = group.related.some(x => HelperService.isExpense(x.type))
    const hasIncome = group.related.some(x => !HelperService.isExpense(x.type))
    if (hasExpense && hasIncome) {
      return RelatedProgressType.Balance
    }
    return hasIncome ? RelatedProgressType.Income : RelatedProgressType.Expense
  }

  // The movements a goal is offered for when registering: a saving with savings, a payment with expenses,
  // a collection with incomes and an event (incomes minus expenses) with both
  public static getRelatedMovementTypes = (type: RelatedProgressType): CategoryType[] => {
    switch (type) {
      case RelatedProgressType.Saving: return [CategoryType.saving]
      case RelatedProgressType.Income: return [CategoryType.income]
      case RelatedProgressType.Balance: return [CategoryType.income, CategoryType.expense]
      default: return [CategoryType.expense]
    }
  }

  // The icon of each kind of group: saving, payment, collection, event
  public static getRelatedIcon = (type: RelatedProgressType): string => {
    switch (type) {
      case RelatedProgressType.Saving: return 'savings'
      case RelatedProgressType.Income: return 'handshake'
      case RelatedProgressType.Balance: return 'luggage'
      default: return 'receipt_long'
    }
  }

  // The kind a group should have with these movements: only savings → saving; a saving group left without
  // savings → payments, collections or balance by its movements; otherwise the one it has
  public static getProgressTypeFor = (group: RelatedMovementModel, related: { type: string }[]): RelatedProgressType => {
    const current = group.progressType ?? HelperService.getRelatedProgressType(group)
    if (related.length === 0) { return current }
    if (related.every(x => HelperService.isSaving(x.type))) { return RelatedProgressType.Saving }
    if (current !== RelatedProgressType.Saving || related.some(x => HelperService.isSaving(x.type))) { return current }
    const hasExpense = related.some(x => HelperService.isExpense(x.type))
    const hasIncome = related.some(x => !HelperService.isExpense(x.type))
    return hasExpense && hasIncome ? RelatedProgressType.Balance : hasIncome ? RelatedProgressType.Income : RelatedProgressType.Expense
  }

  // Saving movements are told apart by their direction: they count neither as income nor as expense
  public static getRelatedSummary = (
    progressType: RelatedProgressType,
    goal: number | null | undefined,
    movements: { amount: number, isExpense: boolean, date?: Date, direction?: SavingDirection }[]
  ): RelatedMovementSummaryModel => {
    const sum = (list: { amount: number }[], keepSign = false) => list.reduce((a, b) => a + (keepSign ? b.amount : Math.abs(b.amount)), 0)
    const savings = movements.filter(x => !!x.direction)
    const others = movements.filter(x => !x.direction)
    const times = movements.filter(x => !!x.date).map(x => x.date!.getTime())
    const lastDate = times.length ? new Date(Math.max(...times)) : undefined
    return new RelatedMovementSummaryModel(
      progressType,
      Math.abs(Number(goal ?? 0)),
      sum(others.filter(x => x.isExpense)),
      sum(others.filter(x => !x.isExpense)),
      movements.length,
      lastDate,
      sum(savings.filter(x => x.direction === SavingDirection.Deposit)),
      sum(savings.filter(x => x.direction === SavingDirection.Withdrawal)),
      sum(savings.filter(x => x.direction === SavingDirection.Yield), true)
    )
  }

  // getName receives the stored name (a translation key for system categories) and returns the text shown to the user
  public static categoriesByType = (
    categories: CategoryModel[],
    type: CategoryType,
    getName: (name: string) => string = (name) => name
  ): CategoryModel[] => categories
    .filter(x => x.type.toLocaleLowerCase() === type.toLowerCase())
    .sort((a, b) => HelperService.compareCategoryOrder(a, b, getName))

  // Lower order first; categories with the same order are sorted alphabetically
  public static compareCategoryOrder = (
    a: CategoryModel,
    b: CategoryModel,
    getName: (name: string) => string = (name) => name
  ): number => (a.order - b.order) || getName(a.name).localeCompare(getName(b.name))

  // New categories go to the end of their list (categories without a position do not count)
  public static getNextCategoryOrder = (categories: CategoryModel[], type: string): number => {
    const orders = categories
      .filter(x => x.type.toLowerCase() === type.toLowerCase())
      .map(x => x.order ?? 0)
      .filter(x => x < UNSET_CATEGORY_ORDER)
    return orders.length ? Math.max(...orders) + 1 : 0
  }

  // Budget of every expense category that has one, compared with what the given movements spent on it
  public static getBudgetStatuses = (categories: CategoryModel[], movements: MovementModel[]): Map<string, BudgetStatusModel> => {
    const statuses = new Map<string, BudgetStatusModel>()
    categories
      .filter(x => (x.budget ?? 0) > 0 && HelperService.isExpense(x.type))
      .forEach(category => {
        const spent = movements
          .filter(x => x.categoryId === category.id && HelperService.isExpense(x.type))
          .reduce((total, x) => total + Math.abs(x.amount), 0)
        statuses.set(category.id, new BudgetStatusModel(spent, category.budget!))
      })
    return statuses
  }

  public static isUnsetCategoryOrder = (order: number | undefined): boolean => (order ?? 0) >= UNSET_CATEGORY_ORDER

  // Amounts are stored positive; expenses are shown negative and savings with their effect on the saved balance
  public static getSignedAmount = (movement: MovementModel): number => {
    if (HelperService.isSaving(movement.type)) {
      return HelperService.getSavingEffect(movement)
    }
    return HelperService.isExpense(movement.type) ? -Math.abs(movement.amount) : Math.abs(movement.amount)
  }

  // First day of the viewed month, or today when the current month is viewed
  public static getDefaultMovementDate = (yearMonth: YearMonthModel): Date => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const isCurrentMonth = today.getFullYear() === Number(yearMonth.year) && today.getMonth() === Number(yearMonth.month)
    return isCurrentMonth ? today : new Date(Number(yearMonth.year), Number(yearMonth.month), 1)
  }

  public static convertStringToMonthType = (value: string): MonthType => Number.parseInt(Object.entries(MonthType).find(([key, val]) => val === value)![0])

  public static getSearchMessage = (): YearMonthModel => {
    const date = new Date();
    return new YearMonthModel(date.getFullYear(), date.getMonth())
  }

  public static getMarkValues = (configuration: ConfigurationModel | undefined): [string, string] => {
    const englishMarkConfiguration: [string, string] = ['separator.0', ',']
    const spanishMarkConfiguration: [string, string] = ['separator,0', '.']
    return configuration && configuration.number === NumberType.Spanish ? spanishMarkConfiguration : englishMarkConfiguration
  }

  public static getRelatedMovementToSave = (relatedList: RelatedMapModel[]): Record<string, string>[] => relatedList.map(y => {
    const relatedValue: Record<string, string> = {}
    relatedValue['id'] = y.id,
    relatedValue['type'] = y.type
    return relatedValue
  })
}
