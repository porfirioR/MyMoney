import { Component, OnInit } from '@angular/core'
import { FormControl, FormGroup, Validators } from '@angular/forms'
import { ActivatedRoute } from '@angular/router'
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog'
import { TranslateService } from '@ngx-translate/core'
import { firstValueFrom, take } from 'rxjs'
import { NumberType } from '../../enums/number-type.enum'
import { LanguageType } from '../../enums/language-type.enum'
import { RelatedProgressType } from '../../enums/related-progress-type.enum'
import { RelatedMovementForm } from '../../forms/related-movement.form'
import { MovementModel } from '../../models/movement.model'
import { RelatedMovementModel } from '../../models/related-movement.model'
import { RelatedMovementSummaryModel } from '../../models/related-movement-summary.model'
import { RelatedMapModel } from '../../models/related-map-model'
import { ConfigurationModel } from '../../models/configuration.model'
import { MissingYieldModel } from '../../models/move-to-saving.model'
import { MovementService } from '../../services/movement.service'
import { RelatedMovementService } from '../../services/related-movement.service'
import { HelperService } from '../../services/helper.service'
import { UserService } from '../../services/user.service'
import { NavigationService } from '../../services/navigation.service'
import { NotificationService } from '../../services/notification.service'
import { MoveToSavingService } from '../../services/move-to-saving.service'
import { DialogAddMovementComponent } from '../dialog-add-movement/dialog-add-movement.component'
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component'
import { RegisterMovementComponent } from '../register-movement/register-movement.component'

// The screen of a group. A new one starts with its data (name, what it follows, goal) and is created with Save.
// An existing one shows its summary and movements first: adding or removing movements is saved right away,
// and its data is edited in a folded section with its own Save
@Component({
  selector: 'app-upsert-related-movement',
  templateUrl: './upsert-related-movement.component.html',
  styleUrls: ['./upsert-related-movement.component.scss']
})
export class UpsertRelatedMovementComponent implements OnInit {
  protected loading = true
  protected movements: MovementModel[] = []
  protected formGroup = new FormGroup<RelatedMovementForm>({
    id: new FormControl(null),
    name: new FormControl(null, Validators.required),
    progressType: new FormControl(RelatedProgressType.Saving, Validators.required),
    goal: new FormControl(null, Validators.min(0)),
    showInUpsertMovement: new FormControl(false)
  })
  protected summary: RelatedMovementSummaryModel = HelperService.getRelatedSummary(RelatedProgressType.Saving, 0, [])
  // What the group follows, as cards: the most common first
  protected purposes = [RelatedProgressType.Saving, RelatedProgressType.Expense, RelatedProgressType.Income, RelatedProgressType.Balance]
    .map(type => ({ type, icon: HelperService.getRelatedIcon(type), shownIn: HelperService.getRelatedMovementTypes(type).map(x => x.toLowerCase()) }))
  // The kind changed by itself after adding or removing movements: the screen says so
  protected autoChanged = false
  protected title = 'groups.new'
  protected numberType = NumberType.English
  protected language = LanguageType.English
  protected saving = false
  // A movement being added, removed or a yield being loaded
  protected busy = false
  protected thousandSeparator = '.'
  protected mask = 'separator.0'
  protected group?: RelatedMovementModel
  protected missingYield?: MissingYieldModel
  // The data of an existing group starts folded: the movements are what is looked at most
  protected dataOpen = false
  private id = ''

  constructor(
    private readonly activatedRoute: ActivatedRoute,
    private readonly relatedMovementsService: RelatedMovementService,
    private readonly movementService: MovementService,
    private readonly translateService: TranslateService,
    private readonly dialog: MatDialog,
    private readonly userService: UserService,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly moveToSavingService: MoveToSavingService,
  ) {
    const configuration = this.activatedRoute.snapshot.data['config'] as ConfigurationModel
    ;[this.mask, this.thousandSeparator] = HelperService.getMarkValues(configuration)
    this.numberType = configuration.number
    this.language = configuration.language
    this.id = this.activatedRoute.snapshot.params['id']
  }

  protected get isNew(): boolean {
    return !this.id
  }

  protected get type(): RelatedProgressType {
    return this.formGroup.controls.progressType.value ?? RelatedProgressType.Saving
  }

  ngOnInit(): void {
    // The summary follows the form so the user sees the effect of the goal and kind right away
    this.formGroup.controls.progressType.valueChanges.subscribe(() => this.refreshSummary())
    this.formGroup.controls.goal.valueChanges.subscribe(() => this.refreshSummary())
    if (this.isNew) {
      this.dataOpen = true
      this.loading = false
      return
    }
    this.load(true)
  }

  protected exit = (): void => {
    this.navigationService.back('/related-movements')
  }

  protected choosePurpose = (type: RelatedProgressType): void => {
    this.autoChanged = false
    this.formGroup.controls.progressType.setValue(type)
    this.formGroup.controls.progressType.markAsDirty()
  }

  protected addMovement = (): void => {
    const dialogRef = this.dialog.open(DialogAddMovementComponent, {
      width: '460px',
      maxWidth: '92vw',
      height: '85%',
      maxHeight: '720px',
      autoFocus: false,
      panelClass: 'add-movement-dialog',
      data: { excludedIds: this.movements.map(x => x.id!) }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe((movements: MovementModel[] | undefined) => {
      if (!movements?.length) { return }
      const added = movements.filter(x => !this.movements.some(y => y.id === x.id))
      this.setMovements([...this.movements, ...added])
      this.persistMovements('groups.added', { count: added.length })
    })
  }

  protected removeMovement = (movement: MovementModel): void => {
    if (this.isNew) {
      this.setMovements(this.movements.filter(x => x.id !== movement.id))
      return
    }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('related-movement-messages.title-delete-movement'),
        message: this.translateService.instant('related-movement-messages.question-delete-movement')
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(confirmed => {
      if (!confirmed) { return }
      this.setMovements(this.movements.filter(x => x.id !== movement.id))
      this.persistMovements('related-movement-messages.movement-removed')
    })
  }

  // The same form of the movements screen, opened over the group
  protected editMovement = (movement: MovementModel): void => {
    const dialogRef = this.dialog.open(RegisterMovementComponent, {
      width: '500px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      autoFocus: false,
      data: { movement: { ...movement, date: new Date(movement.time) } }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe((saved?: boolean) => {
      // An edit can change the amount, the date or even the id (type change): the group is read again
      if (saved && !this.isNew) {
        this.load(false)
      }
    })
  }

  protected addMissingYield = async (): Promise<void> => {
    if (!this.missingYield || this.busy) { return }
    this.busy = true
    try {
      await this.moveToSavingService.addMissingYield(this.missingYield)
      this.notificationService.message('missing-yield.added')
      this.load(false)
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.busy = false
    }
  }

  protected setFinished = async (finished: boolean): Promise<void> => {
    if (!this.group) { return }
    try {
      await this.relatedMovementsService.setFinished(this.id, finished)
      this.group.finishedAt = finished ? Date.now() : undefined
      this.refreshHints()
      this.notificationService.message(finished ? 'related-movement-messages.finished' : 'related-movement-messages.reopened')
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  protected iconOf = (type: RelatedProgressType): string => HelperService.getRelatedIcon(type)

  protected get shownIn(): string[] {
    return HelperService.getRelatedMovementTypes(this.type).map(x => x.toLowerCase())
  }

  // Leaves the data as it is saved
  protected cancelData = (): void => {
    this.dataOpen = false
    if (!this.group) { return }
    this.formGroup.reset({
      id: this.group.id,
      name: this.group.name,
      progressType: HelperService.getRelatedProgressType(this.group),
      goal: this.group.totalAmount ? Math.abs(this.group.totalAmount) : null,
      showInUpsertMovement: this.group.showInUpsertMovement
    })
    this.refreshSummary()
  }

  protected isExpense = (movement: MovementModel): boolean => HelperService.isExpense(movement.type)

  protected isSaving = (movement: MovementModel): boolean => HelperService.isSaving(movement.type)

  protected getSignedAmount = (movement: MovementModel): number => HelperService.getSignedAmount(movement)

  // Savings next to incomes or expenses: the progress only counts one kind
  protected get hasMixedMovements(): boolean {
    return this.movements.some(x => this.isSaving(x)) && this.movements.some(x => !this.isSaving(x))
  }

  // Draws the year over the first movement of each year: groups can span several
  protected isFirstOfYear = (index: number): boolean =>
    index === 0 || this.movements[index - 1].date!.getFullYear() !== this.movements[index].date!.getFullYear()

  protected trackById = (_: number, movement: MovementModel): string => movement.id!

  protected categoryName = (movement: MovementModel): string => this.translateService.instant(movement.categoryName ?? '')

  // A new group is created with its movements; an existing one only saves its data (the movements are already saved)
  protected save = (): void => {
    if (this.formGroup.invalid || this.saving) { return }
    this.saving = true
    const value = this.formGroup.getRawValue()
    const data = {
      name: value.name!.trim(),
      totalAmount: Number(value.goal ?? 0),
      showInUpsertMovement: !!value.showInUpsertMovement,
      progressType: value.progressType!,
      expenseAmount: this.summary.expenseAmount,
      incomeAmount: this.summary.incomeAmount
    }
    const request$ = this.isNew
      ? this.relatedMovementsService.create({ ...data, owner: '', related: this.relatedToSave() }).then(() => this.exit())
      : this.relatedMovementsService.updateFields(this.id, data).then(() => {
        this.group = { ...this.group!, ...data }
        this.title = data.name
        this.formGroup.markAsPristine()
        this.dataOpen = false
        this.saving = false
      })
    request$.then(() => {
      this.notificationService.message(`Related Movement was ${this.isNew ? 'created' : 'updated'}`)
    }).catch(e => {
      this.saving = false
      this.notificationService.error(e)
    })
  }

  private load = (first: boolean): void => {
    this.relatedMovementsService.getById(this.id).pipe(take(1)).subscribe({
      next: async (group) => {
        if (!group) {
          this.exit()
          return
        }
        this.group = group
        this.title = group.name
        if (first || this.formGroup.pristine) {
          this.formGroup.reset({
            id: group.id,
            name: group.name,
            progressType: HelperService.getRelatedProgressType(group),
            goal: group.totalAmount ? Math.abs(group.totalAmount) : null,
            showInUpsertMovement: group.showInUpsertMovement
          }, { emitEvent: false })
        }
        try {
          const movements = await firstValueFrom(this.movementService.getMovementsByRelated(group.related))
          this.setMovements(movements)
          // Opening a group of savings saved as payments fixes its kind too
          if (group.progressType !== this.type) {
            await this.relatedMovementsService.updateFields(this.id, { progressType: this.type })
          }
        } catch (e) {
          this.notificationService.error(e)
        }
        this.loading = false
      },
      error: (e) => {
        this.loading = false
        this.notificationService.error(e)
        this.exit()
      }
    })
  }

  // Adding and removing in an existing group is saved right away, with its kind when it changed by itself
  private persistMovements = (message: string, params?: object): void => {
    if (this.isNew) { return }
    this.busy = true
    this.relatedMovementsService.updateFields(this.id, { related: this.relatedToSave(), progressType: this.type })
      .then(() => {
        this.group = { ...this.group!, related: this.relatedToSave(), progressType: this.type }
        this.refreshHints()
        this.notificationService.message(this.translateService.instant(message, params))
      })
      .catch(e => {
        this.notificationService.error(e)
        this.load(false)
      })
      .finally(() => this.busy = false)
  }

  private relatedToSave = (): Record<string, string>[] =>
    HelperService.getRelatedMovementToSave(this.movements.map(x => new RelatedMapModel(x.id!, x.type)))

  private setMovements = (movements: MovementModel[]): void => {
    const categories = this.userService.getAllCategories()
    this.movements = movements
      .map(x => {
        const category = categories.find(y => y.id === x.categoryId)
        x.date = new Date(x.time)
        x.categoryName = category?.name
        x.memorandum = x.memorandum ? x.memorandum : this.translateService.instant(category?.name ?? '')
        return x
      })
      .sort((a, b) => b.time - a.time)
    this.adjustProgressType()
    this.refreshSummary()
    this.refreshHints()
  }

  // Only savings → a saving group; a saving group left without savings → payments, collections or balance
  private adjustProgressType = (): void => {
    const current = this.type
    const next = HelperService.getProgressTypeFor({ progressType: current, related: [] } as unknown as RelatedMovementModel, this.movements)
    if (next !== current) {
      this.formGroup.controls.progressType.setValue(next, { emitEvent: false })
      this.autoChanged = true
    }
  }

  private refreshHints = (): void => {
    const savings = this.movements.filter(x => this.isSaving(x))
    this.missingYield = this.isNew || this.group?.finishedAt
      ? undefined
      : this.moveToSavingService.missingYieldOf(savings, this.group?.name ?? '', this.id)
  }

  private refreshSummary = (): void => {
    const value = this.formGroup.getRawValue()
    this.summary = HelperService.getRelatedSummary(
      value.progressType ?? RelatedProgressType.Saving,
      value.goal,
      this.movements.map(x => ({ amount: x.amount, isExpense: HelperService.isExpense(x.type), date: x.date, direction: x.direction }))
    )
  }
}
