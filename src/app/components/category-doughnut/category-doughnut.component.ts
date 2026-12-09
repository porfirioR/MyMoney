import { Component, Input, OnChanges } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { ChartConfiguration, ChartOptions } from 'chart.js';
import { skip } from 'rxjs';
import { NumberType } from '../../enums/number-type.enum';
import { GroupMovementCategoryModel } from '../../models/group-movement-category.model';
import { ChartHelper } from '../../services/chart.helper';
import { ThemeService } from '../../services/theme.service';

// One slice of the chart: a category, or "Others" with the smallest ones
interface SliceModel {
  label: string
  amount: number
  color: string
  // Only "Others": how many categories it joins
  count?: number
}

// What part of the total each category is: a doughnut with the colors of the categories and the total in the middle.
// It has no legend: the list of categories below is the legend (same colors, with the percent)
@Component({
  selector: 'app-category-doughnut',
  templateUrl: './category-doughnut.component.html',
  styleUrls: ['./category-doughnut.component.scss']
})
export class CategoryDoughnutComponent implements OnChanges {
  // Already with chartColor (ChartHelper.setColors)
  @Input() groups: GroupMovementCategoryModel[] = []
  // What each category counts (savings: only what was deposited)
  @Input() amountOf: (group: GroupMovementCategoryModel) => number = x => x.amount
  // Under the total: "gastos", "ingresos"…
  @Input() caption = ''
  @Input() numberType: string = NumberType.English
  @Input() hideAmounts = false
  // More categories than this: the biggest ones and "Others"
  private readonly maxSlices = 6
  private slices: SliceModel[] = []
  protected total = 0
  protected data: ChartConfiguration<'doughnut'>['data'] = { labels: [], datasets: [] }
  protected options: ChartOptions<'doughnut'> = {}

  constructor(
    private readonly translate: TranslateService,
    private readonly themeService: ThemeService
  ) {
    // The line between slices is the color of the card, which changes with the theme
    this.themeService.isDark$.pipe(skip(1), takeUntilDestroyed()).subscribe(() => this.build())
  }

  ngOnChanges(): void {
    this.build()
  }

  protected get totalText(): string {
    return this.hideAmounts ? '••••' : ChartHelper.short(this.total, this.numberType)
  }

  private build = (): void => {
    const groups = this.groups
      .map(group => ({ group, amount: this.amountOf(group) }))
      .filter(x => x.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    this.total = groups.reduce((sum, x) => sum + x.amount, 0)
    const shown = groups.length > this.maxSlices ? groups.slice(0, this.maxSlices - 1) : groups
    const rest = groups.slice(shown.length)
    this.slices = shown.map(x => ({
      label: this.translate.instant(x.group.categoryName),
      amount: x.amount,
      color: x.group.chartColor ?? ChartHelper.othersColor
    }))
    if (rest.length > 0) {
      this.slices.push({
        label: this.translate.instant('doughnut-chart.others'),
        amount: rest.reduce((sum, x) => sum + x.amount, 0),
        color: ChartHelper.othersColor,
        count: rest.length
      })
    }
    // The color of the card, so the slices look apart
    const border = this.themeService.isDark ? '#424242' : '#ffffff'
    this.data = {
      labels: this.slices.map(x => x.label),
      datasets: [{
        data: this.slices.map(x => x.amount),
        backgroundColor: this.slices.map(x => x.color),
        hoverBackgroundColor: this.slices.map(x => x.color),
        borderColor: border,
        hoverBorderColor: border,
        borderWidth: 2,
        hoverOffset: 6
      }]
    }
    this.options = {
      responsive: true,
      maintainAspectRatio: true,
      cutout: '68%',
      layout: { padding: 8 },
      locale: this.numberType,
      plugins: {
        legend: { display: false },
        tooltip: {
          displayColors: true,
          callbacks: {
            // "Supermercado: 4.000.000 · 23%"; "Otras 7 categorías: …"
            title: (items) => {
              const slice = this.slices[items[0]?.dataIndex]
              if (!slice) { return '' }
              return slice.count ? this.translate.instant('doughnut-chart.others-count', { count: slice.count }) : slice.label
            },
            label: (item) => {
              const slice = this.slices[item.dataIndex]
              if (!slice) { return '' }
              const percent = ChartHelper.percent(this.total > 0 ? slice.amount * 100 / this.total : 0, this.numberType)
              return this.hideAmounts ? percent : `${new Intl.NumberFormat(this.numberType).format(slice.amount)} · ${percent}`
            }
          }
        }
      }
    }
  }
}
