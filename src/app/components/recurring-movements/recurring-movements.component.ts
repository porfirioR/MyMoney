import { Component, OnInit } from '@angular/core';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, take } from 'rxjs';
import { CategoryModel } from '../../models/category.model';
import { RecurringMovementModel } from '../../models/recurring-movement.model';
import { HelperService } from '../../services/helper.service';
import { NotificationService } from '../../services/notification.service';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { UserService } from '../../services/user.service';
import { NumberType } from '../../enums/number-type.enum';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';
import { DialogEditRecurringComponent } from '../dialog-edit-recurring/dialog-edit-recurring.component';
import { ProgressService } from '../../services/progress.service';

// Every fixed movement: change its amount, day or description, pause it or delete it
@Component({
  selector: 'app-recurring-movements',
  templateUrl: './recurring-movements.component.html',
  styleUrls: ['./recurring-movements.component.scss']
})
export class RecurringMovementsComponent implements OnInit {
  protected loading = true
  protected recurring: RecurringMovementModel[] = []
  protected numberType = NumberType.English
  protected hideAmounts = HelperService.readHideAmounts()
  private categories: CategoryModel[] = []
  private readonly currentMonth = RecurringMovementService.monthKey(new Date().getFullYear(), new Date().getMonth())

  constructor(
    private readonly progressService: ProgressService,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly userService: UserService,
    private readonly notificationService: NotificationService,
    private readonly translate: TranslateService,
    private readonly dialog: MatDialog,
    private readonly router: Router
  ) { }

  ngOnInit(): void {
    this.numberType = this.userService.item!.userConfiguration.number
    this.categories = this.userService.getAllCategories()
    this.load()
  }

  protected getCategory = (recurring: RecurringMovementModel): CategoryModel | undefined =>
    this.categories.find(x => x.id === recurring.categoryId)

  // "Not this month" was chosen for the current month
  protected isSkipped = (recurring: RecurringMovementModel): boolean =>
    !!recurring.skippedMonths?.includes(this.currentMonth)

  protected isSaving = (recurring: RecurringMovementModel): boolean => HelperService.isSaving(recurring.type)

  protected isExpense = (recurring: RecurringMovementModel): boolean => HelperService.isExpense(recurring.type)

  // Expenses first, then incomes and savings; each group by day of the month
  private sort = (items: RecurringMovementModel[]): RecurringMovementModel[] => {
    const order = (x: RecurringMovementModel) => this.isExpense(x) ? 0 : this.isSaving(x) ? 2 : 1
    return items.sort((a, b) => Number(b.active) - Number(a.active) || order(a) - order(b) || a.day - b.day)
  }

  protected edit = (recurring: RecurringMovementModel): void => {
    const dialogRef = this.dialog.open(DialogEditRecurringComponent, {
      width: '420px',
      maxWidth: '95vw',
      autoFocus: false,
      data: { ...recurring }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe((saved?: boolean) => {
      if (saved) { this.load() }
    })
  }

  protected toggleActive = async (recurring: RecurringMovementModel): Promise<void> => {
    try {
      await this.progressService.track(this.recurringMovementService.save({ ...recurring, active: !recurring.active }))
      this.notificationService.message(recurring.active ? 'recurring-messages.paused' : 'recurring-messages.resumed')
      this.load()
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  protected remindThisMonth = async (recurring: RecurringMovementModel): Promise<void> => {
    try {
      await this.progressService.track(this.recurringMovementService.unskipMonth(recurring.id!, this.currentMonth))
      this.notificationService.message('recurring-messages.unskipped')
      this.load()
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  // The movements already loaded stay: only the reminder of the next months goes away
  protected delete = (recurring: RecurringMovementModel): void => {
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translate.instant('recurring-messages.delete-title'),
        message: this.translate.instant('recurring-messages.delete-message')
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(async (confirmed: boolean) => {
      if (!confirmed) { return }
      try {
        await this.progressService.track(this.recurringMovementService.delete(recurring.id!))
        this.notificationService.message('recurring-messages.deleted')
        this.load()
      } catch (e) {
        this.notificationService.error(e)
      }
    })
  }

  protected exit = (): void => {
    this.router.navigate([''])
  }

  private load = async (): Promise<void> => {
    this.loading = true
    try {
      this.recurring = this.sort(await firstValueFrom(this.recurringMovementService.getAll()))
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.loading = false
    }
  }
}
