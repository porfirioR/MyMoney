import { Component, OnInit, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { formatNumber } from '@angular/common';
import { BaseChartDirective } from 'ng2-charts';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { catchError, combineLatest, map, Observable, of, skip, take, tap } from 'rxjs';
import { ChartConfiguration } from 'chart.js';
import { LanguageType } from '../../enums/language-type.enum';
import { NumberType } from '../../enums/number-type.enum';
import { CategoryType } from '../../enums/category-type.enum';
import { MonthType } from '../../enums/month-type.enum';
import { MovementService } from '../../services/movement.service';
import { UserService } from '../../services/user.service';
import { GroupMovementCategoryModel, GroupMovementMonthModel } from '../../models/group-movement-category.model';
import { MovementModel } from '../../models/movement.model';
import { ChartModel } from '../../models/chart.model';
import { AnnualReportExportModel, CategoryMonthlyAmountModel } from '../../models/annual-report-export.model';
import { NotificationService } from '../../services/notification.service';
import { ThemeService } from '../../services/theme.service';
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR } from '../../constants/category.constants';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { MatExpansionPanel } from '@angular/material/expansion';
import { RelatedMovementService } from '../../services/related-movement.service';
import { RegisterMovementComponent } from '../register-movement/register-movement.component';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';
import { HelperService } from '../../services/helper.service';
import { SavingTotalsModel } from '../../models/saving-totals.model';
import { CarryOverService } from '../../services/carry-over.service';
import { SearchHelper } from '../../services/search.helper';
import { ComparisonHelper, ComparisonModel } from '../../services/comparison.helper';
import { ChartHelper } from '../../services/chart.helper';

// Incomes and expenses of the whole year before: the totals are cut at the same day, the bars use every month
interface PreviousYearModel {
  expense: MovementModel[]
  income: MovementModel[]
}

// A line of the result: "Gastaste − 58.000.000", and below how it went against the year before
interface ResultRowModel {
  type: CategoryType
  label: string
  title: string
  sign: '' | '−' | '+'
  amount: number
  // Without movements there is no panel to open
  hasDetails: boolean
  comparison?: { text: string, good?: boolean }
}

@Component({
  selector: 'app-annual-report',
  templateUrl: './annual-report.component.html',
  styleUrls: ['./annual-report.component.scss']
})
export class AnnualReportComponent implements OnInit {
  private minValidYear = 2018
  protected year: number = new Date().getFullYear()
  // One bar per month with what was left (incomes - expenses): green to the right, red to the left
  protected monthsChartData: ChartConfiguration<'bar'>['data'] = {
    labels: Object.keys(MonthType).filter((v) => isNaN(Number(v))).map(x => this.translateService.instant(x)),
    datasets: [{ data: [], label: '' }]
  }
  // Incomes, expenses and saved money (deposits - withdrawals) of each month, for the tooltip of its bar
  private monthTotals: { income: number, expense: number, saved: number }[] = []
  private chartLocale: string = NumberType.English
  protected monthsChart = new ChartModel('bar', [], {
    responsive: true,
    indexAxis: 'y',
    // Tapping a month opens its report
    onClick: (_, elements) => this.openMonth(elements[0]?.index),
    onHover: (event, elements) => {
      const target = event.native?.target as HTMLElement | undefined
      if (target) { target.style.cursor = elements.length > 0 ? 'pointer' : 'default' }
    },
    scales: {
      x: {
        beginAtZero: true
      }
    },
    plugins: {
      legend: {
        display: false
      },
      title: {
        display: true,
        text: this.translateService.instant('months-chart.title')
      },
      subtitle: {
        display: true,
        text: this.translateService.instant('months-chart.subtitle'),
        padding: { bottom: 8 }
      },
      tooltip: {
        displayColors: false,
        callbacks: {
          // "Cobraste 22.200.000", "Gastaste 17.000.000", "Ahorraste 1.000.000", "Te quedó 4.200.000"
          label: (item) => {
            const totals = this.monthTotals[item.dataIndex]
            if (!totals) { return '' }
            const format = (amount: number) => new Intl.NumberFormat(this.chartLocale).format(Math.abs(amount))
            const left = this.getMonthLeft(totals)
            const lines = [
              this.translateService.instant('months-chart.income', { amount: format(totals.income) }),
              this.translateService.instant('months-chart.expense', { amount: format(totals.expense) })
            ]
            // Only months with savings: money put in leaves less, money taken out leaves more
            if (totals.saved !== 0) {
              lines.push(this.translateService.instant(totals.saved > 0 ? 'months-chart.saved' : 'months-chart.withdrawn', { amount: format(totals.saved) }))
            }
            lines.push(this.translateService.instant(left >= 0 ? 'months-chart.left' : 'months-chart.short', { amount: format(left) }))
            return lines
          },
          footer: () => this.translateService.instant('months-chart.open')
        }
      }
    }
  }, false)
  protected loading: boolean = true
  // Reload after editing or deleting: the report stays on screen so the open panels are kept
  protected refreshing: boolean = false
  protected incomeGroupMovementCategoryModel!: GroupMovementCategoryModel[]
  protected expenseGroupMovementCategoryModel!: GroupMovementCategoryModel[]
  // Savings of the year: they are neither incomes nor expenses, and they only show when the year has some
  protected savingGroupMovementCategoryModel: GroupMovementCategoryModel[] = []
  protected savingTotals = new SavingTotalsModel()
  protected available: number = 0
  // Everything kept in the savings on December 31 (movements of every year up to then)
  protected savingClosingBalance: number = 0
  // Carried balance (configuration): on January 1 (or on the first day of its start month, that year) and at the
  // end of the year (today while it runs). undefined while it is off, the year is before its start or it could not be read; opening null while reading
  protected carryOver?: { opening: number | null, closing: number, startMonth?: string }
  private carryOverYear?: number
  protected numberType = NumberType.English
  protected language = LanguageType.English
  protected incomeAmount: number = 0
  protected expenseAmount: number = 0
  protected balance: number = 0
  protected yearRange: number[] = []
  // Local search inside the categories and movements of the year
  protected searchText = ''
  protected searching = false
  protected visibleIncomeGroups: GroupMovementCategoryModel[] = []
  protected visibleExpenseGroups: GroupMovementCategoryModel[] = []
  protected visibleSavingGroups: GroupMovementCategoryModel[] = []
  protected searchCount = 0
  protected searchTotal: number | null = null
  // Against the year before: each category
  protected comparisons = new Map<string, ComparisonModel>()
  protected previousYearLabel = ''
  // The result of the year as a bill: incomes - expenses - saved
  protected resultRows: ResultRowModel[] = []
  protected biggestExpense = ''
  // While the year runs: "2025 se cuenta hasta la misma fecha (3 dic)", or that it is too early to compare
  protected comparisonNote = ''
  private previous?: { year: number, data: PreviousYearModel | null }

  constructor(
    private readonly movementService: MovementService,
    private readonly userService: UserService,
    private translateService: TranslateService,
    private route: ActivatedRoute,
    private readonly router: Router,
    private readonly notificationService: NotificationService,
    private readonly themeService: ThemeService,
    private readonly dialog: MatDialog,
    private readonly relatedMovementService: RelatedMovementService,
    private readonly carryOverService: CarryOverService
  ) {
    // Chart colors come from Chart.defaults and the theme, so the charts on screen are redrawn when it changes
    this.themeService.isDark$.pipe(skip(1), takeUntilDestroyed()).subscribe(() => {
      this.paintMonthsChart()
      this.charts?.forEach(x => x.chart?.update())
    })
  }

  @ViewChildren(BaseChartDirective) private charts?: QueryList<BaseChartDirective>
  // The details of each total, opened from the header (they are inside *ngIf, so read from the class)
  @ViewChild('incomePanel') protected incomePanel?: MatExpansionPanel
  @ViewChild('expensePanel') protected expensePanel?: MatExpansionPanel
  @ViewChild('savingPanel') protected savingPanel?: MatExpansionPanel
  
  ngOnInit(): void {
    const currentYear = new Date().getFullYear()
    const year = Number(this.route.snapshot.params['year'])
    this.year = Number.isInteger(year) && year >= this.minValidYear && year <= currentYear ? year : currentYear
    // Only years that can have movements: from the first valid year to the current one, newest first
    this.yearRange = Array.from({ length: currentYear - this.minValidYear + 1 }, (_, i) => currentYear - i)
    const config = this.userService.item!.userConfiguration
    this.language = config.language
    this.numberType = config.number
    this.setChartsLocale(config.number)
    this.loadYear(this.year)
  }

  protected get hasSavings(): boolean {
    return !this.savingTotals.isEmpty
  }

  protected get isCurrentYear(): boolean {
    return this.year === new Date().getFullYear()
  }

  protected get hasMovements(): boolean {
    return this.incomeAmount !== 0 || this.expenseAmount !== 0 || this.hasSavings
  }

  protected get outcome(): 'left' | 'short' | 'even' {
    return this.available > 0 ? 'left' : this.available < 0 ? 'short' : 'even'
  }

  // Why there was money left or missing, in a sentence. Breaking even explains itself
  protected get outcomeReason(): string {
    if (this.available === 0) { return '' }
    const saved = this.savingTotals.saved
    return `annual-summary.reason.${this.outcome}${saved > 0 ? '-saving' : saved < 0 ? '-withdrawing' : ''}`
  }

  // The sign is told by the words or shown apart
  protected absolute = (amount: number): number => Math.abs(amount)

  private subscribeMovements = (expense: MovementModel[], income: MovementModel[], savingsUntilYearEnd: MovementModel[], previous: PreviousYearModel | null): void => {
    this.expenseAmount = 0
    this.incomeAmount = 0
    this.balance = 0
    const [startTime] = this.movementService.getYearTimeRange(this.year)
    const saving = savingsUntilYearEnd.filter(x => x.time >= startTime)
    this.prepareChartDataForExpenseCategory(expense)
    this.prepareChartDataForIncomeCategory(income)
    this.prepareSavings(saving, savingsUntilYearEnd)
    this.prepareMonthsChartData(expense, income, saving)
    this.prepareSummary(savingsUntilYearEnd, previous)
    this.balance = this.incomeAmount - this.expenseAmount
    // Without the noise of adding decimals (0.1 + 0.2), so breaking even is exactly 0
    this.available = Math.round((this.balance - this.savingTotals.saved) * 100) / 100
    this.loadCarryOver(expense, income, saving)
    // New references, so the charts already drawn are redrawn with the new values
    this.monthsChartData = { ...this.monthsChartData }
    this.applySearch()
    this.loading = false
    this.refreshing = false
  }

  // The balance at the end of the year is the opening one plus what was left in the year since the start of the option
  private loadCarryOver = async (expense: MovementModel[], income: MovementModel[], saving: MovementModel[]): Promise<void> => {
    const year = this.year
    const start = this.carryOverService.getStart()
    if (!start || start.year > year) {
      this.carryOver = undefined
      return
    }
    const month = start.year === year ? start.month : 0
    const fromStart = (list: MovementModel[]) => list.filter(x => x.time >= start.time)
    const left = fromStart(income).reduce((a, b) => a + b.amount, 0)
      - fromStart(expense).reduce((a, b) => a + b.amount, 0)
      - HelperService.getSavingTotals(fromStart(saving)).saved
    const startMonth = month > 0 ? ComparisonHelper.monthName(new Date(year, month, 1), this.language) : undefined
    // Reloads after editing keep the previous value on screen while reading
    const keep = this.carryOverYear === year && this.carryOver ? this.carryOver : undefined
    this.carryOverYear = year
    this.carryOver = keep ?? { opening: null, closing: 0, startMonth }
    try {
      const opening = await this.carryOverService.getOpeningBalance(year, month)
      if (this.year !== year) { return }
      this.carryOver = opening === undefined ? undefined : { opening, closing: opening + left, startMonth }
    } catch (e) {
      console.error(e)
      if (this.year === year) { this.carryOver = undefined }
    }
  }

  private prepareChartDataForIncomeCategory = (income: MovementModel[]): void => {
    income.sort((a, b) => a.categoryId.localeCompare(b.categoryId))
    this.incomeGroupMovementCategoryModel = this.groupByCategoryName(income)
    this.incomeAmount = income.reduce((a, b) => a + b.amount, 0)
    // Each category with its own color in the chart
    ChartHelper.setColors(this.incomeGroupMovementCategoryModel)
  }

  private prepareChartDataForExpenseCategory = (expense: MovementModel[]): void => {
    expense.sort((a, b) => a.categoryId.localeCompare(b.categoryId))
    this.expenseGroupMovementCategoryModel = this.groupByCategoryName(expense)
    this.expenseAmount = expense.reduce((a, b) => a + b.amount, 0)
    ChartHelper.setColors(this.expenseGroupMovementCategoryModel)
  }

  private prepareSavings = (saving: MovementModel[], savingsUntilYearEnd: MovementModel[]): void => {
    this.savingTotals = HelperService.getSavingTotals(saving)
    const balances = HelperService.getSavingBalances(savingsUntilYearEnd)
    this.savingClosingBalance = [...balances.values()].reduce((a, b) => a + b, 0)
    saving.sort((a, b) => a.categoryId.localeCompare(b.categoryId))
    this.savingGroupMovementCategoryModel = this.groupByCategoryName(saving)
    this.savingGroupMovementCategoryModel.forEach(x => {
      x.saving = HelperService.getSavingTotals(x.movements)
      x.closingBalance = balances.get(x.categoryId!) ?? 0
    })
  }

  // "In which months did I fall short?": what was left each month, like "Available": incomes - expenses - saved.
  // The current month stronger
  private prepareMonthsChartData = (expense: MovementModel[], income: MovementModel[], saving: MovementModel[]): void => {
    const ofMonth = (movements: MovementModel[], month: number): MovementModel[] => movements
      .filter(x => { const date = new Date(x.time); return date.getFullYear() === this.year && date.getMonth() === month })
    const sumOfMonth = (movements: MovementModel[], month: number): number => ofMonth(movements, month).reduce((total, x) => total + x.amount, 0)
    this.monthTotals = []
    for (let month = 0; month < 12; month++) {
      this.monthTotals.push({
        income: sumOfMonth(income, month),
        expense: sumOfMonth(expense, month),
        saved: HelperService.getSavingTotals(ofMonth(saving, month)).saved
      })
    }
    this.paintMonthsChart()
  }

  // The same as "Available" of the month: yields stay inside the saving, so they do not count
  private getMonthLeft = (totals: { income: number, expense: number, saved: number }): number =>
    totals.income - totals.expense - totals.saved

  // The bars with the colors of the theme: green the months with money left, red the ones that fell short
  private paintMonthsChart = (): void => {
    const now = new Date()
    const currentMonth = this.year === now.getFullYear() ? now.getMonth() : -1
    const green = ChartHelper.cssVar('--success')
    const red = ChartHelper.cssVar('--danger')
    const data: (number | null)[] = []
    const colors: string[] = []
    const borders: string[] = []
    for (let month = 0; month < 12; month++) {
      const totals = this.monthTotals[month] ?? { income: 0, expense: 0, saved: 0 }
      // The months still to come of the current year have no bar
      const future = this.year > now.getFullYear() || (currentMonth >= 0 && month > currentMonth)
      const left = this.getMonthLeft(totals)
      data.push(future ? null : left)
      const color = left >= 0 ? green : red
      // The current month stronger than the closed ones (a hex color with 99 at the end is 60% opaque)
      colors.push(month === currentMonth ? color : `${color}99`)
      borders.push(color)
    }
    this.monthsChartData.datasets = [{
      data,
      label: this.translateService.instant('months-chart.title'),
      backgroundColor: colors,
      hoverBackgroundColor: borders,
      borderColor: borders,
      borderWidth: data.map((_, month) => month === currentMonth ? 2 : 0),
      borderRadius: 4
    }]
    this.monthsChartData = { ...this.monthsChartData }
  }

  // The report of that month, with its expenses (from there the type can be changed)
  private openMonth = (month: number | undefined): void => {
    if (month === undefined || this.monthsChartData.datasets[0]?.data[month] === null) { return }
    this.router.navigate(['report-month', CategoryType.expense], { queryParams: { year: this.year, month } })
  }

  // The URL follows the selected year, so reloading or going back keeps it
  protected yearChanges = (selectedYear: number): void => {
    this.year = selectedYear
    this.router.navigate(['annual-report', selectedYear], { replaceUrl: true })
    this.loadYear(selectedYear)
  }

  private loadYear = (year: number, silent = false): void => {
    if (silent) {
      this.refreshing = true
    } else {
      this.loading = true
      // Another year: the previous search would only show empty results. Reloads after editing or deleting keep it
      this.searchText = ''
    }
    combineLatest([this.getMovementForCategoriesByYear(year).pipe(take(1)), this.getPreviousYear(year)]).pipe(take(1)).subscribe({
      next: ([[expense, income, saving], previous]) => this.subscribeMovements(expense, income, saving, previous),
      error: (e) => {
        this.loading = false
        this.refreshing = false
        this.notificationService.error(e)
      }
    })
  }

  // Read once per year shown: reloads after editing reuse it. Without it the report still works
  private getPreviousYear = (year: number): Observable<PreviousYearModel | null> => {
    if (this.previous?.year === year) {
      return of(this.previous.data)
    }
    return combineLatest([
      this.movementService.getBySelectedYear(CategoryType.expense, year - 1).pipe(take(1)),
      this.movementService.getBySelectedYear(CategoryType.income, year - 1).pipe(take(1))
    ]).pipe(
      take(1),
      map(([expense, income]): PreviousYearModel | null => ({ expense, income })),
      tap(data => this.previous = { year, data }),
      catchError(() => of(null))
    )
  }

  private prepareSummary = (savingsUntilYearEnd: MovementModel[], previous: PreviousYearModel | null): void => {
    this.comparisons = new Map()
    this.comparisonNote = ''
    const saved = this.savingTotals.saved
    this.resultRows = [
      { type: CategoryType.income, label: 'annual-summary.row.income', title: 'Income details', sign: '', amount: this.incomeAmount, hasDetails: true },
      { type: CategoryType.expense, label: 'annual-summary.row.expense', title: 'Expense details', sign: '−', amount: this.expenseAmount, hasDetails: true },
      // Taking out more than what was put in adds to the result
      {
        type: CategoryType.saving,
        label: saved < 0 ? 'annual-summary.row.withdrawn' : 'annual-summary.row.saving',
        title: 'saving-messages.details',
        sign: saved < 0 ? '+' : '−',
        amount: saved,
        hasDetails: this.hasSavings
      }
    ]
    if (previous) {
      this.compareWithPreviousYear(savingsUntilYearEnd, previous)
    }
    // Who does not save does not need the row, unless the year before did
    this.resultRows = this.resultRows.filter(x => x.type !== CategoryType.saving || x.hasDetails || x.comparison)
    // The groups are sorted by amount: the first one is the biggest expense
    const biggest = this.expenseGroupMovementCategoryModel[0]
    this.biggestExpense = biggest ? this.translateService.instant('annual-summary.biggest-expense', {
      category: this.translateService.instant(biggest.categoryName),
      amount: formatNumber(biggest.amount, this.numberType)
    }) : ''
  }

  // The savings of the year before come from the same reading (every saving up to the end of this year)
  private compareWithPreviousYear = (savingsUntilYearEnd: MovementModel[], previous: PreviousYearModel): void => {
    const period = ComparisonHelper.previousYear(this.year)
    this.previousYearLabel = String(this.year - 1)
    if (period.tooEarly) {
      this.comparisonNote = this.translateService.instant('compare-messages.too-early-year')
      return
    }
    const inPeriod = (x: MovementModel) => x.time >= period.start && x.time <= period.end
    const before: Record<string, MovementModel[]> = {
      [CategoryType.expense]: previous.expense.filter(inPeriod),
      [CategoryType.income]: previous.income.filter(inPeriod),
      [CategoryType.saving]: savingsUntilYearEnd.filter(inPeriod)
    }
    const groupsByType: Record<string, GroupMovementCategoryModel[]> = {
      [CategoryType.expense]: this.expenseGroupMovementCategoryModel,
      [CategoryType.income]: this.incomeGroupMovementCategoryModel,
      [CategoryType.saving]: this.savingGroupMovementCategoryModel
    }
    this.resultRows.forEach(row => {
      const groups = groupsByType[row.type]
      const previousTotals = ComparisonHelper.totalsByCategory(before[row.type])
      groups.forEach(group => {
        const comparison = ComparisonHelper.compare(group.amount, previousTotals.get(group.categoryId!) ?? 0, row.type)
        if (comparison && group.categoryId) {
          this.comparisons.set(group.categoryId, comparison)
        }
      })
      // "Sacaste del ahorro, menos de la mitad que en 2025" would compare different things
      const total = row.amount < 0 ? undefined : ComparisonHelper.compare(row.amount, ComparisonHelper.total(before[row.type], row.type), row.type)
      if (total) {
        row.comparison = this.describeComparison(total, new Map(groups.map(x => [x.categoryId!, x.amount])), previousTotals)
      }
    })
    if (period.partial && this.resultRows.some(x => x.comparison)) {
      this.comparisonNote = this.translateService.instant('annual-summary.same-date', {
        year: this.previousYearLabel,
        date: ComparisonHelper.dayName(period.cutDate, this.language)
      })
    }
  }

  // "Menos de la mitad que en 2025 (9.000.000), sobre todo por Viajes". The amount is always the one of the year before.
  // Only the big changes have a color and a cause
  private describeComparison = (comparison: ComparisonModel, current: Map<string, number>, previous: Map<string, number>): ResultRowModel['comparison'] => {
    const isBig = ComparisonHelper.isBigChange(comparison)
    const causeId = isBig ? ComparisonHelper.cause(current, previous, comparison.kind) : undefined
    const cause = causeId ? this.userService.getAllCategories().find(x => x.id === causeId)?.name : undefined
    const text = this.translateService.instant('annual-summary.versus', {
      words: this.translateService.instant(`compare-messages.words.${comparison.word}`, { times: comparison.times }),
      period: this.previousYearLabel,
      amount: formatNumber(comparison.previous, this.numberType)
    })
    return {
      text: ComparisonHelper.capitalize(text)
        + (cause ? this.translateService.instant('compare-messages.because', { category: this.translateService.instant(cause) }) : ''),
      good: isBig ? comparison.good : undefined
    }
  }

  protected trackByRow = (_: number, row: ResultRowModel): string => row.type

  // A row of the result opens its details below and scrolls to them
  protected openDetails = (type: CategoryType): void => {
    const [panel, id] = type === CategoryType.income ? [this.incomePanel, 'income-details']
      : type === CategoryType.expense ? [this.expensePanel, 'expense-details']
      : [this.savingPanel, 'saving-details']
    if (!panel) { return }
    panel.open()
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  protected onSearch = (text: string): void => {
    this.searchText = text
    this.applySearch()
  }

  // A category whose name matches shows all its movements; otherwise only the movements that match,
  // still split by month. Detail panels and categories with results are opened
  private applySearch = (): void => {
    const query = SearchHelper.parse(this.searchText)
    this.searching = query.active
    const filter = (groups: GroupMovementCategoryModel[]): GroupMovementCategoryModel[] => {
      if (!query.active) { return groups }
      return groups
        .map(group => {
          const categoryName = this.translateService.instant(group.categoryName)
          if (SearchHelper.matchesText(query, categoryName)) {
            return group
          }
          const movements = group.movements.filter(x => SearchHelper.matchesMovement(query, x, categoryName))
          const amount = movements.reduce((total, x) => total + this.getAmount(x), 0)
          const filtered = new GroupMovementCategoryModel(group.categoryName, group.icon, group.color, group.backgroundColor, amount, movements, group.categoryId)
          filtered.months = this.groupByMonth(movements)
          filtered.saving = group.saving ? HelperService.getSavingTotals(movements) : undefined
          filtered.closingBalance = group.closingBalance
          return filtered
        })
        .filter(group => group.movements.length > 0)
    }
    this.visibleIncomeGroups = filter(this.incomeGroupMovementCategoryModel)
    this.visibleExpenseGroups = filter(this.expenseGroupMovementCategoryModel)
    this.visibleSavingGroups = filter(this.savingGroupMovementCategoryModel)
    const results = [...this.visibleIncomeGroups, ...this.visibleExpenseGroups, ...this.visibleSavingGroups].flatMap(x => x.movements)
    this.searchCount = query.active ? results.length : 0
    this.searchTotal = query.active ? SearchHelper.getTotal(results) : null
  }

  // The same form of the movements screen, opened over the report so it is not lost
  protected editMovement = (movement: MovementModel): void => {
    if (this.refreshing) { return }
    const dialogRef = this.dialog.open(RegisterMovementComponent, {
      width: '500px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      autoFocus: false,
      data: { movement: { ...movement } }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe((saved?: boolean) => {
      if (saved) {
        this.loadYear(this.year, true)
      }
    })
  }

  protected deleteMovement = (movement: MovementModel): void => {
    if (this.refreshing) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('movement-messages.title-delete'),
        message: this.translateService.instant('movement-messages.question-delete')
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(result => {
      if (!result) { return }
      this.refreshing = true
      this.movementService.delete(movement.id!, movement.type)
        .then(() => this.relatedMovementService.removeMovements([movement.id!]))
        .then(() => {
          this.movementService.deleteMovementForList(movement.id!)
          this.notificationService.message('movement-messages.deleted')
          this.loadYear(this.year, true)
        }).catch((e) => {
          this.refreshing = false
          this.notificationService.error(e)
        })
    })
  }

  // Keeps the panels (and whether they are open) when the report is reloaded
  // While searching, each new text creates the panels again so the ones with results open
  protected trackByCategory = (_: number, group: GroupMovementCategoryModel): string =>
    this.searching ? `${group.categoryName}|${this.searchText}` : group.categoryName

  protected trackByMonth = (_: number, month: GroupMovementMonthModel): number => month.month

  protected trackByMovement =(_: number, movement: MovementModel): string => movement.id!

  // Ticks and tooltips of every chart use the configured number format
  private setChartsLocale = (locale: string): void => {
    this.chartLocale = locale
    this.monthsChart.chartOptions = { ...this.monthsChart.chartOptions, locale }
  }

  // Incomes and expenses are shown positive; savings with their effect on the balance
  protected getAmount = (movement: MovementModel): number =>
    HelperService.isSaving(movement.type) ? HelperService.getSavingEffect(movement) : movement.amount

  private groupByCategoryName = (movements: MovementModel[]): GroupMovementCategoryModel[] => {
    const groups: GroupMovementCategoryModel[] = []
    movements.forEach((movement) => {
      // Hidden categories are included: their movements still count for the year
      const category = this.userService.getAllCategories().find(x => x.id === movement.categoryId)
      movement.categoryName = category?.name ?? ''
      movement.color = category?.color ?? DEFAULT_ICON_COLOR
      movement.backgroundColor = category?.backgroundColor ?? DEFAULT_BACKGROUND_COLOR
      movement.date = new Date(movement.time)
      // A saving adds its effect on the balance: deposits add, withdrawals subtract
      const amount = this.getAmount(movement)
      const movementCategory = groups.find(x => x.categoryName == movement.categoryName)
      if (movementCategory) {
        movementCategory.movements.push(movement)
        movementCategory.movements.sort((a, b) => a.time - b.time)
        movementCategory.amount += amount
      } else {
        groups.push(new GroupMovementCategoryModel(movement.categoryName, movement.icon, movement.color!, movement.backgroundColor!, amount, [movement], movement.categoryId))
      }
    })
    groups.sort((a, b) => b.amount - a.amount)
    groups.forEach(x => x.months = this.groupByMonth(x.movements))
    return groups
  }

  // Only the months that have movements, in calendar order
  private groupByMonth = (movements: MovementModel[]): GroupMovementMonthModel[] => {
    const months = new Map<number, GroupMovementMonthModel>()
    movements.forEach(movement => {
      const month = new Date(movement.time).getMonth()
      const group = months.get(month) ?? new GroupMovementMonthModel(month, new Date(this.year, month, 1))
      group.movements.push(movement)
      group.amount += this.getAmount(movement)
      months.set(month, group)
    })
    return [...months.values()].sort((a, b) => a.month - b.month)
  }

  protected exportReport = (): void => {
    const report: AnnualReportExportModel = {
      year: this.year,
      generatedAt: new Date().toISOString().split('T')[0],
      summary: {
        totalIncome: this.incomeAmount,
        totalExpense: this.expenseAmount,
        balance: this.balance
      },
      categoriesByMonth: {
        expense: this.buildMonthlyCategoryBreakdown(this.expenseGroupMovementCategoryModel),
        income: this.buildMonthlyCategoryBreakdown(this.incomeGroupMovementCategoryModel)
      }
    }
    // A year without savings exports the same as before
    if (this.hasSavings) {
      report.summary.totalDeposited = this.savingTotals.deposited
      report.summary.totalWithdrawn = this.savingTotals.withdrawn
      report.summary.totalYields = this.savingTotals.yields
      report.summary.totalSaved = this.savingTotals.saved
      report.summary.available = this.available
      report.summary.savingBalanceAtYearEnd = this.savingClosingBalance
      report.categoriesByMonth.saving = this.buildMonthlyCategoryBreakdown(this.savingGroupMovementCategoryModel)
    }
    this.downloadJson(report, `annual-report-${this.year}.json`)
  }

  private buildMonthlyCategoryBreakdown = (groups: GroupMovementCategoryModel[]): CategoryMonthlyAmountModel[] => {
    const monthKeys = Object.keys(MonthType).filter((v) => isNaN(Number(v)))
    return groups.map(group => {
      const months = monthKeys.reduce((acc, monthKey) => ({ ...acc, [monthKey]: 0 }), {} as Record<string, number>)
      group.movements.forEach(movement => {
        const monthKey = MonthType[new Date(movement.time).getMonth()]
        months[monthKey] += this.getAmount(movement)
      })
      return { category: group.categoryName, total: group.amount, months }
    })
  }

  private downloadJson = (data: unknown, filename: string): void => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a: HTMLAnchorElement = document.createElement('a') as HTMLAnchorElement
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  private getMovementForCategoriesByYear = (year: number) => combineLatest([
    this.movementService.getBySelectedYear(CategoryType.expense, year),
    this.movementService.getBySelectedYear(CategoryType.income, year),
    this.movementService.getSavingsUntil(this.movementService.getYearTimeRange(year)[1])
  ])
  
}
