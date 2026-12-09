import { Component, Inject } from '@angular/core';
import { MatLegacyDialogRef as MatDialogRef, MAT_LEGACY_DIALOG_DATA as MAT_DIALOG_DATA } from '@angular/material/legacy-dialog';
import { CategoryModel } from '../../models/category.model';
import { RecurringMovementModel, RecurringToLoadModel } from '../../models/recurring-movement.model';
import { HelperService } from '../../services/helper.service';
import { NotificationService } from '../../services/notification.service';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { UserService } from '../../services/user.service';

export interface DialogLoadRecurringData {
  pending: RecurringMovementModel[]
  year: number
  month: number
}

// The fixed movements of the month still to load: each one can be unchecked, change its amount or be skipped this month
@Component({
  selector: 'app-dialog-load-recurring',
  templateUrl: './dialog-load-recurring.component.html',
  styleUrls: ['./dialog-load-recurring.component.scss']
})
export class DialogLoadRecurringComponent {
  protected rows: RecurringToLoadModel[]
  protected loading = false
  protected mask = 'separator.0'
  protected thousandSeparator = '.'
  protected date: Date
  protected language: string
  private categories: CategoryModel[]

  constructor(
    private readonly dialogRef: MatDialogRef<DialogLoadRecurringComponent, boolean>,
    @Inject(MAT_DIALOG_DATA) private readonly data: DialogLoadRecurringData,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly notificationService: NotificationService,
    userService: UserService
  ) {
    [this.mask, this.thousandSeparator] = HelperService.getMarkValues(userService.item!.userConfiguration)
    this.categories = userService.getAllCategories()
    this.language = userService.item!.userConfiguration.language
    this.date = new Date(data.year, data.month, 1)
    this.rows = data.pending.map(recurring => ({ recurring, amount: recurring.amount, selected: true }))
  }

  protected get selectedCount(): number {
    return this.rows.filter(x => x.selected && Number(x.amount) > 0).length
  }

  protected get allSelected(): boolean {
    return this.rows.length > 0 && this.rows.every(x => x.selected)
  }

  protected get someSelected(): boolean {
    return !this.allSelected && this.rows.some(x => x.selected)
  }

  // Marcar todos / Desmarcar todos, like the other lists with checkboxes
  protected toggleAll = (): void => {
    const select = !this.allSelected
    this.rows.forEach(x => x.selected = select)
  }

  protected getCategory = (recurring: RecurringMovementModel): CategoryModel | undefined =>
    this.categories.find(x => x.id === recurring.categoryId)

  protected getDay = (recurring: RecurringMovementModel): Date =>
    new Date(RecurringMovementService.getTime(recurring, this.data.year, this.data.month))

  protected isSaving = (recurring: RecurringMovementModel): boolean => HelperService.isSaving(recurring.type)

  protected isExpense = (recurring: RecurringMovementModel): boolean => HelperService.isExpense(recurring.type)

  // "Not this month": it stops being reminded until next month
  protected skip = async (row: RecurringToLoadModel): Promise<void> => {
    this.loading = true
    try {
      await this.recurringMovementService.skipMonth(row.recurring.id!, RecurringMovementService.monthKey(this.data.year, this.data.month))
      this.rows = this.rows.filter(x => x !== row)
      if (this.rows.length === 0) {
        this.dialogRef.close(true)
      }
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.loading = false
    }
  }

  protected load = async (): Promise<void> => {
    if (this.selectedCount === 0 || this.loading) { return }
    this.loading = true
    try {
      const rows = this.rows.map(x => ({ ...x, amount: Math.abs(Number(x.amount)) }))
      const count = await this.recurringMovementService.load(rows, this.data.year, this.data.month)
      this.notificationService.message('recurring-messages.loaded', { count })
      this.dialogRef.close(true)
    } catch (e) {
      this.loading = false
      this.notificationService.error(e)
    }
  }

  protected cancel = (): void => this.dialogRef.close(false)
}
