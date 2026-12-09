import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR, ICON_COLOR_PRESETS } from '../constants/category.constants';
import { GroupMovementCategoryModel } from '../models/group-movement-category.model';

// Colors of the charts: each category with its own color, and the theme colors for good and bad news
export class ChartHelper {
  // Categories that keep the default colors, or repeat one already used, take the next of these
  private static readonly palette = [
    ...ICON_COLOR_PRESETS.filter(x => x !== DEFAULT_ICON_COLOR && x !== DEFAULT_BACKGROUND_COLOR),
    '#5e35b1', '#00acc1', '#7cb342', '#f4511e', '#546e7a', '#c0ca33', '#ec407a', '#26a69a'
  ]
  // Background colors too light to see on a white card
  private static readonly tooLight = [DEFAULT_BACKGROUND_COLOR, '#eeeeee']
  // The slice that joins the smallest categories
  static readonly othersColor = '#9e9e9e'

  // A color of the theme (--success, --danger, --saving…), already resolved for the canvas
  static cssVar(name: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  }

  // The icon color of each category, if it has one of its own; else its background; else one of the palette.
  // Never the same color twice, so two categories are never confused in the chart
  static setColors(groups: GroupMovementCategoryModel[]): void {
    const used = new Set<string>()
    let next = 0
    groups.forEach(group => {
      const icon = group.color?.toLowerCase()
      const background = group.backgroundColor?.toLowerCase()
      let color = icon && icon !== DEFAULT_ICON_COLOR && icon !== DEFAULT_BACKGROUND_COLOR ? icon
        : background && !ChartHelper.tooLight.includes(background) ? background
        : undefined
      if (!color || used.has(color)) {
        // Some palette color not used yet (if all are, they repeat)
        const free = ChartHelper.palette.find(x => !used.has(x))
        color = free ?? ChartHelper.palette[next++ % ChartHelper.palette.length]
      }
      used.add(color)
      group.chartColor = color
    })
  }

  // "17 M", "741 mil": short, for the middle of a chart
  static short(amount: number, locale: string): string {
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(amount)
  }

  // "23%", "<1%"
  static percent(value: number, locale: string): string {
    if (value > 0 && value < 1) { return '<1%' }
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)}%`
  }
}
