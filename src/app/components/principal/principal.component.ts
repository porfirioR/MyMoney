import { Component, HostListener, OnInit } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { combineLatest, firstValueFrom, Observable, take } from 'rxjs';
import { CategoryModel } from '../../models/category.model';
import { GroupDateMovementModel } from '../../models/group-date-movement.model';
import { MovementModel } from '../../models/movement.model';
import { YearMonthModel } from '../../models/year-month-model';
import { SavingTotalsModel } from '../../models/saving-totals.model';
import { MovementService } from '../../services/movement.service';
import { UserService } from '../../services/user.service';
import { HelperService } from '../../services/helper.service';
import { SearchHelper } from '../../services/search.helper';
import { NotificationService } from '../../services/notification.service';
import { MoveToSavingService } from '../../services/move-to-saving.service';
import { SelectYearMonthComponent } from '../select-year-mount/select-year-month.component';
import { DialogLoadRecurringComponent, DialogLoadRecurringData } from '../dialog-load-recurring/dialog-load-recurring.component';
import { RecurringMovementModel } from '../../models/recurring-movement.model';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { CarryOverService } from '../../services/carry-over.service';
import { CategoryType } from '../../enums/category-type.enum';
import { NumberType } from '../../enums/number-type.enum';
import { APP_NAME } from '../../constants/app.constants';

@Component({
  selector: 'app-principal',
  templateUrl: './principal.component.html',
  styleUrls: ['./principal.component.scss'],
})
export class PrincipalComponent implements OnInit {
  protected hideAmounts = false
  protected income: number = 0
  protected expenses: number = 0
  protected balance: number = 0
  // Third column (saved) and the line below (available = incomes - expenses - saved)
  protected savingTotals = new SavingTotalsModel()
  protected available: number = 0
  // Carried balance (option of the configuration): what was left before this month. undefined while it is off,
  // the month is before its start or it could not be read (without internet); null while it is being read
  protected openingBalance?: number | null
  private openingBalanceKey = ''
  protected yearMonth!: YearMonthModel
  protected movements: MovementModel[] = []
  protected loading = true
  protected groupDateMovementList: GroupDateMovementModel[] = []
  // Every category (also hidden ones) so old movements still show their name
  protected categories: CategoryModel[] = []
  protected categoryType = CategoryType
  protected title = APP_NAME
  protected numberType = NumberType.English
  // Expense categories over or close to their monthly budget; the alert only shows when one of them is above 0
  protected budgetsOver = 0
  protected budgetsNear = 0
  // Fixed movements of the month still to load (only months up to the current one)
  protected pendingRecurring: RecurringMovementModel[] = []
  // Search inside the movements of the month only (local, nothing is read again)
  protected searchText = ''
  protected visibleDays: GroupDateMovementModel[] = []
  protected searchCount = 0
  protected searchTotal: number | null = null
  // Shown once to who has categories that look like savings ("Ahorro", "Inversiones"...)
  protected showMoveToSaving = false
  // Shown after scrolling about half a screen, to go back to the totals in one tap
  protected showScrollTop = false

  constructor(
    private readonly dialog: MatDialog,
    private readonly movementService: MovementService,
    private readonly userService: UserService,
    private readonly notificationService: NotificationService,
    private readonly moveToSavingService: MoveToSavingService,
    private readonly translate: TranslateService,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly carryOverService: CarryOverService
  ) {
    this.yearMonth = this.userService.getSelectedYearMonth()
    this.hideAmounts = HelperService.readHideAmounts()
  }

  // The user data (categories and configuration) is already loaded by UserGuard
  ngOnInit(): void {
    this.categories = this.userService.getAllCategories()
    this.numberType = this.userService.item!.userConfiguration.number
    this.moveToSavingService.shouldShowNotice().then(show => this.showMoveToSaving = show)
    this.loadMovements()
  }

  @HostListener('window:scroll')
  protected onWindowScroll(): void {
    this.showScrollTop = window.scrollY > window.innerHeight / 2
  }

  protected scrollToTop = (): void => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  protected toggleAmountsVisibility = (): void => {
    this.hideAmounts = !this.hideAmounts
    try {
      localStorage.setItem(HelperService.hideAmountsStorageKey, String(this.hideAmounts))
    } catch { }
  }

  protected dismissMoveToSaving = (): void => {
    this.showMoveToSaving = false
    this.moveToSavingService.dismissNotice().catch((e) => this.notificationService.error(e))
  }

  protected openYearMonth = (): void => {
    const dialogRef = this.dialog.open(SelectYearMonthComponent, {
      width: '400px',
      data: this.yearMonth
    })

    dialogRef.afterClosed().pipe(take(1)).subscribe((result: YearMonthModel) => {
      if (result && (this.yearMonth?.month !== result.month || this.yearMonth?.year !== result.year)) {
        this.yearMonth = result;
        this.userService.setSelectedYearMonth(result)
        this.loadMovements()
      }
    })
  }

  // The balance at the end of the month: what was left before plus what is left this month
  protected get closingBalance(): number {
    return (this.openingBalance ?? 0) + this.available
  }

  // Both notices share one line, so each one uses its short text
  protected get compactNotices(): boolean {
    return (this.budgetsOver > 0 || this.budgetsNear > 0) && this.pendingRecurring.length > 0
  }

  protected openRecurring = (): void => {
    const data: DialogLoadRecurringData = { pending: this.pendingRecurring, year: this.yearMonth.year, month: this.yearMonth.month }
    const dialogRef = this.dialog.open(DialogLoadRecurringComponent, { width: '480px', maxWidth: '95vw', autoFocus: false, data })
    dialogRef.afterClosed().pipe(take(1)).subscribe((changed?: boolean) => {
      if (changed) { this.loadMovements() }
    })
  }

  protected onSearch = (text: string): void => {
    this.searchText = text
    this.applySearch()
  }

  private loadMovements = (): void => {
    this.loading = true
    // Another month: the previous search would only show empty results
    this.searchText = ''
    this.getMovements().subscribe({
      next: (movements) => this.prepareMovementListToView(movements),
      error: (e) => {
        this.loading = false
        this.notificationService.error(e)
      }
    })
  }

  private getMovements = (): Observable<MovementModel[][]> => {
    const month = this.yearMonth?.month!
    const year = this.yearMonth?.year!
    return combineLatest([
      this.movementService.getBySelectedMonth(CategoryType.expense, month, year),
      this.movementService.getBySelectedMonth(CategoryType.income, month, year),
      this.movementService.getBySelectedMonth(CategoryType.saving, month, year)
    ]).pipe(take(1))
  }

  // Future months are not reminded: they are loaded when they come
  private loadPendingRecurring = async (): Promise<void> => {
    const { year, month } = this.yearMonth
    const now = new Date()
    if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth())) {
      this.pendingRecurring = []
      return
    }
    try {
      const recurring = await firstValueFrom(this.recurringMovementService.getAll())
      // The month may have changed while reading
      if (this.yearMonth.year !== year || this.yearMonth.month !== month) { return }
      this.pendingRecurring = this.recurringMovementService.getPending(recurring, this.movements, year, month)
    } catch (e) {
      // Without the reminder the screen still works
      console.error(e)
      this.pendingRecurring = []
    }
  }

  // Savings show in the list of each day, but they are neither incomes nor expenses
  private prepareMovementListToView = (movements: MovementModel[][]): void => {
    this.income = 0
    this.expenses = 0
    this.groupDateMovementList = []
    this.movements = movements.flat()
    this.movements.forEach(x => x.date = new Date(x.time))
    this.movements = this.movements.sort((a, b) => b.time - a.time)
    this.movements.forEach((movement: MovementModel) => {
      // The current color of the category (the user's own one, or the default of a system category);
      // the color stored in the movement is the one it had when it was created
      const category = this.categories.find(x => x.id === movement.categoryId)
      if (category) {
        movement.color = category.color
        movement.backgroundColor = category.backgroundColor
      }
      const date = movement.date!
      let dateMovement = this.groupDateMovementList.find(x => x.date.getTime() === date.getTime())
      if (dateMovement) {
        dateMovement.movements.push(movement)
      } else {
        dateMovement = new GroupDateMovementModel(date, [movement])
        this.groupDateMovementList.push(dateMovement)
      }
      if (HelperService.isSaving(movement.type)) {
        dateMovement.saving += HelperService.getSavingEffect(movement)
        dateMovement.hasSavings = true
      } else if (HelperService.isExpense(movement.type)) {
        dateMovement.expense += movement.amount
        this.expenses += movement.amount
      } else {
        dateMovement.income += movement.amount
        this.income += movement.amount
      }
    })
    this.movementService.setMovementList(this.movements)
    this.balance = this.income - this.expenses
    // What was put in the savings is no longer available to spend; yields stay inside the saving
    this.savingTotals = HelperService.getSavingTotals(this.movements)
    this.available = this.balance - this.savingTotals.saved
    const budgets = [...HelperService.getBudgetStatuses(this.categories, this.movements).values()]
    this.budgetsOver = budgets.filter(x => x.isOver).length
    this.budgetsNear = budgets.filter(x => x.isNear).length
    this.applySearch()
    this.loading = false
    this.loadPendingRecurring()
    this.loadOpeningBalance()
  }

  // Read after the movements, so the screen does not wait for it; without it the month still shows its available
  private loadOpeningBalance = async (): Promise<void> => {
    const { year, month } = this.yearMonth
    const start = this.carryOverService.getStart()
    const shown = !!start && new Date(year, month, 1).getTime() >= start.time
    // Reloads of the same month keep the value on screen while reading; another month shows it as pending
    const key = year + '-' + month
    this.openingBalance = shown && this.openingBalanceKey === key ? (this.openingBalance ?? null) : (shown ? null : undefined)
    this.openingBalanceKey = key
    if (!shown) { return }
    try {
      const balance = await this.carryOverService.getOpeningBalance(year, month)
      // The month may have changed while reading
      if (this.yearMonth.year !== year || this.yearMonth.month !== month) { return }
      this.openingBalance = balance
    } catch (e) {
      console.error(e)
      this.openingBalance = undefined
    }
  }

  // Days without results are hidden; the totals of each day are those of its results.
  // The header (incomes, expenses, saved, available) keeps the totals of the whole month
  private applySearch = (): void => {
    const query = SearchHelper.parse(this.searchText)
    if (!query.active) {
      this.visibleDays = this.groupDateMovementList
      this.searchCount = 0
      this.searchTotal = null
      return
    }
    const results: MovementModel[] = []
    this.visibleDays = this.groupDateMovementList
      .map(day => {
        const movements = day.movements.filter(x => SearchHelper.matchesMovement(query, x, this.getCategoryName(x)))
        results.push(...movements)
        return this.buildDay(day.date, movements)
      })
      .filter(day => day.movements.length > 0)
    this.searchCount = results.length
    this.searchTotal = SearchHelper.getTotal(results)
  }

  private buildDay = (date: Date, movements: MovementModel[]): GroupDateMovementModel => {
    const day = new GroupDateMovementModel(date, movements)
    movements.forEach(x => {
      if (HelperService.isSaving(x.type)) {
        day.saving += HelperService.getSavingEffect(x)
        day.hasSavings = true
      } else if (HelperService.isExpense(x.type)) {
        day.expense += x.amount
      } else {
        day.income += x.amount
      }
    })
    return day
  }

  // The name the user sees: system categories are translated
  private getCategoryName = (movement: MovementModel): string => {
    const name = this.categories.find(x => x.id === movement.categoryId)?.name ?? movement.categoryName
    return name ? this.translate.instant(name) : ''
  }
}
