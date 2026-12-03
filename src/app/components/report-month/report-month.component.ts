import { Component, OnInit, QueryList, ViewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BaseChartDirective } from 'ng2-charts';
import { FormControl, FormGroup } from '@angular/forms';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { ChartConfiguration, ChartOptions, ChartType } from 'chart.js';
import { catchError, combineLatest, Observable, of, skip, take, tap } from 'rxjs';
import { NumberType } from '../../enums/number-type.enum';
import { CategoryType } from '../../enums/category-type.enum';
import { LanguageType } from '../../enums/language-type.enum';
import { GroupMovementCategoryModel } from '../../models/group-movement-category.model';
import { MovementModel } from '../../models/movement.model';
import { YearMonthModel } from '../../models/year-month-model';
import { MovementService } from '../../services/movement.service';
import { UserService } from '../../services/user.service';
import { SelectYearMonthComponent } from '../select-year-mount/select-year-month.component';
import { TypeForm } from '../../forms/type.form';
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR } from '../../constants/category.constants';
import { HelperService } from '../../services/helper.service';
import { BudgetStatusModel } from '../../models/budget-status.model';
import { SavingTotalsModel } from '../../models/saving-totals.model';
import { NavigationService } from '../../services/navigation.service';
import { NotificationService } from '../../services/notification.service';
import { ThemeService } from '../../services/theme.service';
import { RelatedMovementService } from '../../services/related-movement.service';
import { RegisterMovementComponent } from '../register-movement/register-movement.component';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';
import { SearchHelper } from '../../services/search.helper';
import { ComparisonHelper, ComparisonModel } from '../../services/comparison.helper';

@Component({
  selector: 'app-report-month',
  templateUrl: './report-month.component.html',
  styleUrls: ['./report-month.component.scss']
})
export class ReportMonthComponent implements OnInit {
  protected chartData: ChartConfiguration<'doughnut'>['data'] = {
    labels: [],
    datasets: [
      {
        data: [],
        label: ''
      }
    ]
  }
  protected doughnutChartLabels: string[] = []
  protected chartOptions: ChartOptions = {
    responsive: true,
  }
  protected chartLegend = true;
  protected chartType: ChartType = 'doughnut'
  protected loading: boolean = false
  // Reload after editing or deleting: the report stays on screen so the open panels are kept
  protected refreshing: boolean = false
  protected yearMonth!: YearMonthModel
  protected categoryType = CategoryType
  protected groupMovementCategoryModel: GroupMovementCategoryModel[] = []
  protected formGroup: FormGroup<TypeForm> = new FormGroup<TypeForm>({
    type: new FormControl(this.categoryType.expense),
  })
  protected numberType = NumberType.English
  protected language = LanguageType.English
  // Savings: the chart shows what was deposited in each category, the list the effect on each balance
  protected isSaving = false
  protected savingTotals = new SavingTotalsModel()
  protected hasChart = false
  protected hideAmounts = HelperService.readHideAmounts()
  // Local search inside the categories and movements of the report
  protected searchText = ''
  protected searching = false
  protected visibleGroups: GroupMovementCategoryModel[] = []
  protected searchCount = 0
  protected searchTotal: number | null = null
  // Against the previous month, in words: each category and one sentence for the type
  protected comparisons = new Map<string, ComparisonModel>()
  protected summary = ''
  // "17 M vs 12,2 M en noviembre", under the sentence
  protected summaryDetail = ''
  protected summaryGood?: boolean
  protected summarySame = false
  // "nov", for the categories
  protected previousShort = ''
  // The previous month is read once per month and type: reloads after editing reuse it
  private previous?: { key: string, movements: MovementModel[] | null }

  constructor(
    private readonly activatedRoute: ActivatedRoute,
    private readonly router: Router,
    private readonly movementService: MovementService,
    private readonly userService: UserService,
    private readonly dialog: MatDialog,
    private translate: TranslateService,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly themeService: ThemeService,
    private readonly relatedMovementService: RelatedMovementService
  ) {
    // Chart colors come from Chart.defaults, so the chart on screen is redrawn when the theme changes
    this.themeService.isDark$.pipe(skip(1), takeUntilDestroyed()).subscribe(() => this.charts?.forEach(x => x.chart?.update()))
  }

  @ViewChildren(BaseChartDirective) private charts?: QueryList<BaseChartDirective>
  
  ngOnInit(): void {
    const config = this.userService.item!.userConfiguration
    this.language = config.language
    this.numberType = config.number
    // Chart labels and ticks use the same number format as the rest of the screen
    this.chartOptions = { responsive: true, locale: config.number }
    combineLatest([this.activatedRoute.params, this.activatedRoute.queryParams])
    .subscribe({
      next: ([params, queryParams]) => {
        if (queryParams['year'] && queryParams['month']) {
          this.userService.setSelectedYearMonth(new YearMonthModel(Number(queryParams['year']), Number(queryParams['month'])))
        }
        // Without query params (reload of an old link) the month being viewed is used
        this.yearMonth = this.userService.getSelectedYearMonth()
        const type = params['type']
        this.formGroup.controls.type.setValue(type, { emitEvent: false })
        this.getMovementsByType(type)
      }, error: (e) => this.notificationService.error(e)
    })
    this.formGroup.controls.type.valueChanges.subscribe(type => this.getMovementsByType(type))
  }

  private getMovementsByType = (type: CategoryType | null, silent = false): void => {
    if (silent) {
      this.refreshing = true
    } else {
      this.loading = true
      // Another month or type: the previous search would only show empty results.
      // Reloads after editing or deleting keep it
      this.searchText = ''
    }
    combineLatest([
      this.movementService.getBySelectedMonth(type!, this.yearMonth?.month!, this.yearMonth?.year!).pipe(take(1)),
      this.getPreviousMonth(type!)
    ]).pipe(take(1)).subscribe({
      next: ([movements, previous]) => {
        this.isSaving = HelperService.isSaving(type!)
        movements.sort((a, b) => a.categoryId.localeCompare(b.categoryId))
        this.groupMovementCategoryModel = this.groupByCategoryName(movements)
        this.savingTotals = HelperService.getSavingTotals(movements)
        // A doughnut cannot show negative values: for savings it shows only the deposits
        const chartGroups = this.isSaving ? this.groupMovementCategoryModel.filter(x => (x.saving?.deposited ?? 0) > 0) : this.groupMovementCategoryModel
        const chartAmount = (x: GroupMovementCategoryModel): number => this.isSaving ? x.saving!.deposited : x.amount
        const amountMovements = chartGroups.reduce((a, b) => a + chartAmount(b), 0)
        this.hasChart = chartGroups.length > 0
        this.doughnutChartLabels = chartGroups.map(x => this.labelMovements(x, chartAmount(x), amountMovements))
        this.chartData.labels = this.doughnutChartLabels
        this.chartData.datasets[0].label = type!
        this.chartData.datasets[0].data = chartGroups.map(chartAmount)
        // New reference, so the chart already drawn is redrawn with the new values
        this.chartData = { ...this.chartData }
        this.prepareComparison(type!, movements, previous)
        this.applySearch()
        this.loading = false
        this.refreshing = false
      }, error: (e) => {
        this.loading = false
        this.refreshing = false
        this.notificationService.error(e)
      }
    })
  }

  // Without the previous month the report still works, only without comparing
  private getPreviousMonth = (type: CategoryType): Observable<MovementModel[] | null> => {
    const period = ComparisonHelper.previousMonth(this.yearMonth.year, this.yearMonth.month)
    const key = `${type}|${period.start}|${period.end}`
    if (this.previous?.key === key) {
      return of(this.previous.movements)
    }
    return this.movementService.getBetween(type, period.start, period.end).pipe(
      // Saved, so a reload after editing does not read it again
      tap(movements => this.previous = { key, movements }),
      catchError(() => of(null))
    )
  }

  private prepareComparison = (type: CategoryType, movements: MovementModel[], previous: MovementModel[] | null): void => {
    this.comparisons = new Map()
    this.summary = this.summaryDetail = ''
    this.summaryGood = undefined
    this.summarySame = false
    if (!previous) { return }
    const period = ComparisonHelper.previousMonth(this.yearMonth.year, this.yearMonth.month)
    // The first days of the month say nothing yet: no sentence of more or less, no categories
    if (period.tooEarly) {
      this.summary = this.translate.instant('compare-messages.too-early-month')
      return
    }
    this.previousShort = ComparisonHelper.monthName(period.date, this.language, true)
    const previousName = ComparisonHelper.monthName(period.date, this.language)
    const currentName = ComparisonHelper.monthName(new Date(this.yearMonth.year, this.yearMonth.month, 1), this.language)
    const previousTotals = ComparisonHelper.totalsByCategory(previous)
    const currentTotals = ComparisonHelper.totalsByCategory(movements)
    this.groupMovementCategoryModel.forEach(group => {
      const comparison = ComparisonHelper.compare(group.amount, previousTotals.get(group.categoryId!) ?? 0, type)
      if (comparison && group.categoryId) {
        this.comparisons.set(group.categoryId, comparison)
      }
    })
    const total = ComparisonHelper.compare(ComparisonHelper.total(movements, type), ComparisonHelper.total(previous, type), type)
    if (!total) { return }
    const causeId = ComparisonHelper.cause(currentTotals, previousTotals, total.kind)
    const cause = causeId ? this.userService.getAllCategories().find(x => x.id === causeId)?.name : undefined
    this.summary = ComparisonHelper.sentence(
      (key, params) => this.translate.instant(key, params),
      total, type, period.partial ? 'partial-month' : 'closed', currentName, previousName,
      cause ? this.translate.instant(cause) : undefined
    )
    this.summaryDetail = this.translate.instant(period.partial ? 'compare-messages.amounts-partial' : 'compare-messages.amounts', {
      current: ComparisonHelper.rounded(total.current, this.numberType),
      previous: ComparisonHelper.rounded(total.previous, this.numberType),
      currentName: ComparisonHelper.capitalize(currentName),
      period: ComparisonHelper.capitalize(previousName),
      periodName: previousName
    })
    this.summaryGood = total.good
    this.summarySame = total.kind === 'same'
  }

  protected onSearch = (text: string): void => {
    this.searchText = text
    this.applySearch()
  }

  // A category whose name matches shows all its movements; otherwise only the movements that match,
  // with the amount of those movements. Panels with results are opened
  private applySearch = (): void => {
    const query = SearchHelper.parse(this.searchText)
    this.searching = query.active
    if (!query.active) {
      this.visibleGroups = this.groupMovementCategoryModel
      this.searchCount = 0
      this.searchTotal = null
      return
    }
    this.visibleGroups = this.groupMovementCategoryModel
      .map(group => {
        const categoryName = this.translate.instant(group.categoryName)
        if (SearchHelper.matchesText(query, categoryName)) {
          return group
        }
        const movements = group.movements.filter(x => SearchHelper.matchesMovement(query, x, categoryName))
        const amount = movements.reduce((total, x) => total + (this.isSaving ? HelperService.getSavingEffect(x) : x.amount), 0)
        const filtered = new GroupMovementCategoryModel(group.categoryName, group.icon, group.color, group.backgroundColor, amount, movements, group.categoryId)
        filtered.saving = group.saving ? HelperService.getSavingTotals(movements) : undefined
        return filtered
      })
      .filter(group => group.movements.length > 0)
    const results = this.visibleGroups.flatMap(x => x.movements)
    this.searchCount = results.length
    this.searchTotal = SearchHelper.getTotal(results)
  }

  private reload = (): void => this.getMovementsByType(this.formGroup.controls.type.value, true)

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
        this.reload()
      }
    })
  }

  protected deleteMovement = (movement: MovementModel): void => {
    if (this.refreshing) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translate.instant('movement-messages.title-delete'),
        message: this.translate.instant('movement-messages.question-delete')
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
          this.reload()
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

  protected trackByMovement = (_: number, movement: MovementModel): string => movement.id!

  private groupByCategoryName = (movements: MovementModel[]): GroupMovementCategoryModel[] => {
    const groups: GroupMovementCategoryModel[] = []
    movements.forEach((movement) => {
      // Hidden categories are included: their movements still belong to the month
      const category = this.userService.getAllCategories().find(x => x.id === movement.categoryId)
      movement.categoryName = category?.name ?? ''
      movement.color = category?.color ?? DEFAULT_ICON_COLOR
      movement.backgroundColor = category?.backgroundColor ?? DEFAULT_BACKGROUND_COLOR
      movement.date = new Date(movement.time)
      // A saving adds its effect on the balance: deposits add, withdrawals subtract
      const amount = HelperService.isSaving(movement.type) ? HelperService.getSavingEffect(movement) : movement.amount
      const movementCategory = groups.find(x => x.categoryName == movement.categoryName)
      if (movementCategory) {
        movementCategory.movements.push(movement)
        movementCategory.movements.sort((a, b) => a.time - b.time)
        movementCategory.amount += amount
      } else {
        groups.push(new GroupMovementCategoryModel(movement.categoryName, movement.icon, movement.color!, movement.backgroundColor!, amount, [movement], movement.categoryId))
      }
    })
    groups.filter(x => x.movements.some(y => HelperService.isSaving(y.type))).forEach(x => x.saving = HelperService.getSavingTotals(x.movements))
    groups.sort((a, b) => b.amount - a.amount)
    // Expense categories with a monthly budget show how much of it was spent
    const budgets = HelperService.getBudgetStatuses(this.userService.getAllCategories(), movements)
    groups.forEach(x => x.budget = x.categoryId ? budgets.get(x.categoryId) : undefined)
    return groups
  }

  protected getBudgetBarWidth = (budget: BudgetStatusModel): number => Math.min(budget.percent, 100)

  protected exit = (): void => {
    this.navigationService.back()
  }

  protected getSignedAmount = (movement: MovementModel): number => HelperService.getSignedAmount(movement)

  private labelMovements = (x: GroupMovementCategoryModel, total: number, amountMovements: number): string => {
    return `${this.translate.instant(x.categoryName)} ${((total * 100)/amountMovements).toFixed(1)}%`
  }

  protected openYearMonth = (): void => {
    const dialogRef = this.dialog.open(SelectYearMonthComponent, {
      width: '400px',
      data: this.yearMonth
    })

    dialogRef.afterClosed().pipe(take(1)).subscribe((result: YearMonthModel) => {
      // The URL keeps the month, so reloading or sharing the screen shows the same report;
      // the query params subscription loads the movements
      if (result && (this.yearMonth?.month !== result.month || this.yearMonth?.year !== result.year)) {
        this.router.navigate([], {
          relativeTo: this.activatedRoute,
          queryParams: { year: result.year, month: result.month },
          replaceUrl: true
        })
      }
    })
  }
}
