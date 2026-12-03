import { Component, Inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { MatLegacyDialogRef as MatDialogRef, MAT_LEGACY_DIALOG_DATA as MAT_DIALOG_DATA } from '@angular/material/legacy-dialog';
import { RecurringMovementModel } from '../../models/recurring-movement.model';
import { HelperService } from '../../services/helper.service';
import { NotificationService } from '../../services/notification.service';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { UserService } from '../../services/user.service';

// Amount, day and description of a fixed movement. The change applies to the next months:
// the movements already loaded keep what they had
@Component({
  selector: 'app-dialog-edit-recurring',
  templateUrl: './dialog-edit-recurring.component.html',
  styleUrls: ['./dialog-edit-recurring.component.scss']
})
export class DialogEditRecurringComponent {
  protected days = Array.from({ length: 31 }, (_, i) => i + 1)
  protected remindDaysBefore = RecurringMovementService.remindDaysBefore
  protected mask = 'separator.0'
  protected thousandSeparator = '.'
  protected saving = false
  protected formGroup = new FormGroup({
    memorandum: new FormControl(this.data.memorandum ?? '', Validators.maxLength(50)),
    amount: new FormControl<number | null>(this.data.amount, [Validators.required, Validators.min(1), Validators.max(999999999999)]),
    day: new FormControl(this.data.day, Validators.required),
  })

  constructor(
    private readonly dialogRef: MatDialogRef<DialogEditRecurringComponent, boolean>,
    @Inject(MAT_DIALOG_DATA) private readonly data: RecurringMovementModel,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly notificationService: NotificationService,
    userService: UserService
  ) {
    [this.mask, this.thousandSeparator] = HelperService.getMarkValues(userService.item!.userConfiguration)
  }

  protected save = async (): Promise<void> => {
    if (this.formGroup.invalid || this.saving) { return }
    this.saving = true
    const value = this.formGroup.getRawValue()
    try {
      await this.recurringMovementService.save({
        ...this.data,
        memorandum: (value.memorandum ?? '').trim(),
        amount: Math.abs(Number(value.amount)),
        day: Number(value.day)
      })
      this.notificationService.message('recurring-messages.updated')
      this.dialogRef.close(true)
    } catch (e) {
      this.saving = false
      this.notificationService.error(e)
    }
  }

  protected cancel = (): void => this.dialogRef.close(false)
}
