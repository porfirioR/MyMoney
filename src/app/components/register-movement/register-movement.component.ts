import { Component, ElementRef, Inject, OnInit, Optional, ViewChild } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { MatLegacyDialog as MatDialog, MatLegacyDialogRef as MatDialogRef, MAT_LEGACY_DIALOG_DATA as MAT_DIALOG_DATA } from '@angular/material/legacy-dialog';
import { ActivatedRoute } from '@angular/router';
import { doc } from '@angular/fire/firestore';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, take } from 'rxjs';
import { CategoryType } from '../../enums/category-type.enum';
import { SavingDirection } from '../../enums/saving-direction.enum';
import { InputType } from '../../enums/input-type.enum';
import { MovementModel } from '../../models/movement.model';
import { CategoryModel } from '../../models/category.model';
import { RelatedMovementModel } from '../../models/related-movement.model';
import { HelperService } from '../../services/helper.service';
import { MovementService } from '../../services/movement.service';
import { UserService } from '../../services/user.service';
import { RelatedMovementService } from '../../services/related-movement.service';
import { NavigationService } from '../../services/navigation.service';
import { NotificationService } from '../../services/notification.service';
import { MovementForm } from '../../forms/movement.form';
import { CalculatorDialogData } from '../../models/calculator-dialog-data';
import { DialogCalculatorComponent } from '../dialog-calculator/dialog-calculator.component';
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR } from '../../constants/category.constants';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { NumberType } from '../../enums/number-type.enum';

@Component({
  selector: 'app-register-movement',
  templateUrl: './register-movement.component.html',
  styleUrls: ['./register-movement.component.scss']
})
export class RegisterMovementComponent implements OnInit {
  @ViewChild("memorandum") inputMemorandum?: ElementRef
  protected categoryType = CategoryType
  protected defaultColor = DEFAULT_ICON_COLOR
  protected defaultBackgroundColor = DEFAULT_BACKGROUND_COLOR
  protected minDate = new Date('2018-01-01:00:00:00')
  protected inputCharacter = InputType.Characters
  protected inputDigit = InputType.Digits
  protected formGroup: FormGroup<MovementForm> = new FormGroup<MovementForm>({
    id: new FormControl(''),
    type: new FormControl(this.categoryType.expense),
    icon: new FormControl(null, Validators.required),
    categoryId: new FormControl(null, Validators.required),
    memorandum: new FormControl('', Validators.maxLength(50)),
    date: new FormControl({ value: null, disabled: true }),
    amount: new FormControl(null, [Validators.required, Validators.min(1), Validators.max(999999999999)]),
    color: new FormControl(this.defaultColor),
    backgroundColor: new FormControl(this.defaultBackgroundColor),
    time: new FormControl(null, Validators.required),
    relatedMovements: new FormControl(null),
    direction: new FormControl(SavingDirection.Deposit),
    isLoss: new FormControl(false),
    repeats: new FormControl(false),
  })
  protected savingDirection = SavingDirection
  protected currentCategories: CategoryModel[] = []
  protected loading = true
  protected saving = false
  protected title: string = 'Register movement'
  protected mask = 'separator.0'
  protected thousandSeparator = '.'
  // Groups offered for the current type: saving groups for savings, the others for incomes and expenses
  protected relatedMovements: RelatedMovementModel[] = []
  private groupsShownInMovement: RelatedMovementModel[] = []
  // Editing: the goals that already have the movement. They are always offered (and checked), even hidden,
  // finished or of another type, so saving does not take the movement out of them
  private groupsOfMovement: RelatedMovementModel[] = []
  // Opened as a dialog (e.g. from the annual report) it closes itself instead of navigating back
  protected isDialog = false
  private categoryList!: CategoryModel[]
  protected updateMovement?: MovementModel
  // The movement belongs to a fixed movement that still exists
  protected recurringLinked = false
  // "The saving ended": the amount is all that came back, and what it earned is loaded by itself as a yield
  protected closesSaving = new FormControl(false, { nonNullable: true })
  // What the saving had up to the date of the movement; undefined while it is read
  protected savedBalance?: number
  protected numberType: string = NumberType.English
  // Every saving movement, read once: the same query of the annual report, that needs no extra index
  private allSavings?: MovementModel[]

  constructor(
    private readonly movementService: MovementService,
    private readonly activatedRoute: ActivatedRoute,
    private readonly dialog: MatDialog,
    private readonly userService: UserService,
    private translate: TranslateService,
    private relateMovementService: RelatedMovementService,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly recurringMovementService: RecurringMovementService,
    @Optional() private readonly dialogRef?: MatDialogRef<RegisterMovementComponent, boolean>,
    @Optional() @Inject(MAT_DIALOG_DATA) private readonly dialogData?: { movement: MovementModel }
  ) {
    this.isDialog = !!this.dialogRef
  }

  async ngOnInit(): Promise<void> {
    [this.mask, this.thousandSeparator] = HelperService.getMarkValues(this.userService.item!.userConfiguration)
    this.numberType = this.userService.item!.userConfiguration.number ?? NumberType.English
    this.inputCharacter = this.translate.instant(InputType.Characters)
    this.inputDigit = this.translate.instant(InputType.Digits)
    this.categoryList = this.userService.getActiveCategories()
    const movementId: string | undefined = this.dialogData?.movement.id ?? this.activatedRoute.snapshot.params['id']
    try {
      if (movementId) {
        // Every goal in one reading: the ones shown in Movements and the ones that already have this movement
        const groups = await firstValueFrom(this.relateMovementService.getAll().pipe(take(1)))
        this.groupsShownInMovement = groups.filter(x => x.showInUpsertMovement && !x.finishedAt)
        this.groupsOfMovement = groups.filter(x => x.related?.some(y => y.id === movementId))
      } else {
        this.groupsShownInMovement = await firstValueFrom(this.relateMovementService.getRelatedMovementsShowingInMovements().pipe(take(1)))
      }
      if (movementId) {
        // After a reload the movement is not in the list of the main screen, so it is read from the server
        this.updateMovement = this.dialogData?.movement ?? this.movementService.getMovementById(movementId) ?? await this.movementService.getMovementByIdFromServer(movementId)
        if (!this.updateMovement) {
          this.exit()
          return
        }
        this.title = 'Movement update'
        // A fixed movement deleted before its movements were unlinked leaves them pointing to nothing
        this.recurringLinked = !!this.updateMovement.recurringId
          && await this.recurringMovementService.exists(this.updateMovement.recurringId).catch(() => true)
        this.patchFormGroup(this.updateMovement)
      } else {
        // The app icon shortcuts open this screen with ?type=Income, ?type=Expense or ?type=Saving
        const queryType = this.activatedRoute.snapshot.queryParamMap.get('type')
        const type = Object.values(CategoryType).find(x => x.toLowerCase() === queryType?.toLowerCase()) ?? CategoryType.expense
        // "Add" in the fixed movements screen opens this form with the option already checked
        this.formGroup.controls.repeats.setValue(this.activatedRoute.snapshot.queryParamMap.get('recurring') === '1')
        this.formGroup.controls.type.setValue(type, { emitEvent: false })
        this.relatedMovements = this.getGroupsForType(type)
        this.currentCategories = HelperService.categoriesByType(this.categoryList, type, this.getCategoryName)
        if (this.currentCategories.length > 0) {
          this.selectCategory(this.currentCategories[0])
        }
        // New movements start on today, or on the first day of the month being viewed
        this.setDate(HelperService.getDefaultMovementDate(this.userService.getSelectedYearMonth()))
      }
    } catch (e) {
      this.notificationService.error(e)
      this.exit()
      return
    }

    this.formGroup.controls.type.valueChanges.subscribe({
      next: (type) => {
        // A group of the other kind cannot keep the movement, so its selection goes away
        this.relatedMovements = this.getGroupsForType(type!)
        const visibleIds = this.relatedMovements.map(x => x.id!)
        const selected = this.formGroup.controls.relatedMovements.value ?? []
        this.formGroup.controls.relatedMovements.setValue(selected.filter(x => visibleIds.includes(x)))
        this.currentCategories = HelperService.categoriesByType(this.categoryList, type!, this.getCategoryName)
        const currentCategory = this.currentCategories.find(x => x.id === this.formGroup.controls.categoryId.value)
        if (currentCategory) { return }
        if (this.currentCategories.length > 0) {
          this.selectCategory(this.currentCategories[0])
        } else {
          this.formGroup.controls.icon.setValue(null)
          this.formGroup.controls.categoryId.setValue('')
          this.formGroup.controls.color.setValue(this.defaultColor)
          this.formGroup.controls.backgroundColor.setValue(this.defaultBackgroundColor)
        }
      }
    })
    this.formGroup.controls.memorandum.valueChanges.subscribe({
      next: (value: string | null) => {
        const newValue = value?.replace(/,/g, '')
        this.formGroup.controls.memorandum.patchValue(newValue!, { emitEvent: false })
      }
    })
    this.formGroup.controls.date.valueChanges.subscribe({
      next: (date) => this.setDate(date!)
    })
    // The balance of the saving follows the chosen saving and date
    this.closesSaving.valueChanges.subscribe(() => this.loadSavedBalance())
    this.formGroup.controls.categoryId.valueChanges.subscribe(() => this.loadSavedBalance())
    this.formGroup.controls.time.valueChanges.subscribe(() => this.loadSavedBalance())
    this.loading = false
  }

  protected selectedIcon = (category: CategoryModel): void => {
    this.selectCategory(category)
    this.inputMemorandum?.nativeElement.focus()
    this.formGroup.markAllAsTouched()
  }

  // saved tells the dialog opener whether it has to reload its data
  protected exit = (saved = false): void => {
    if (this.dialogRef) {
      this.dialogRef.close(saved)
    } else {
      this.navigationService.back()
    }
  }

  private getCategoryName = (name: string): string => this.translate.instant(name)

  protected openCalculator = (): void => {
    const dialogRef = this.dialog.open(DialogCalculatorComponent, {
      width: '320px',
      data: { initialValue: this.formGroup.controls.amount.value, thousandSeparator: this.thousandSeparator } as CalculatorDialogData
    })
    dialogRef.afterClosed().subscribe({
      next: (result?: number) => {
        if (result !== undefined && result !== null) {
          this.formGroup.controls.amount.setValue(result)
        }
      }
    })
  }

  protected isSavingType = (): boolean => HelperService.isSaving(this.formGroup.controls.type.value ?? undefined)

  // Yields only make sense for savings that generate interest
  protected canYield = (): boolean =>
    !!this.currentCategories.find(x => x.id === this.formGroup.controls.categoryId.value)?.earnsInterest

  // Day of the month the fixed movement will be reminded: the day of the chosen date
  protected get repeatDay(): number {
    return this.formGroup.controls.date.value?.getDate() ?? new Date().getDate()
  }

  protected isYield = (): boolean => this.isSavingType() && this.formGroup.controls.direction.value === SavingDirection.Yield

  // Only new withdrawals of savings that generate interest (CDA, plazo fijo...) can end the saving
  protected canClose = (): boolean => !this.updateMovement && this.isSavingType()
    && this.formGroup.controls.direction.value === SavingDirection.Withdrawal && this.canYield()

  protected isClosing = (): boolean => this.canClose() && this.closesSaving.value

  // What came back minus what was saved: positive it earned, negative it lost
  protected get closingYield(): number | undefined {
    const amount = this.formGroup.controls.amount.value
    return this.savedBalance === undefined || !amount ? undefined : amount - this.savedBalance
  }

  private loadSavedBalance = async (): Promise<void> => {
    const categoryId = this.formGroup.controls.categoryId.value
    if (!this.closesSaving.value || !categoryId) { return }
    this.savedBalance = undefined
    try {
      this.allSavings ??= await firstValueFrom(this.movementService.getSavingsUntil())
      // Another saving may have been chosen while it was read
      if (categoryId !== this.formGroup.controls.categoryId.value) { return }
      const time = this.formGroup.controls.time.value ?? Date.now()
      // Until the end of the chosen day: a yield loaded that same day counts
      const endOfDay = time + 24 * 60 * 60 * 1000 - 1
      const movements = this.allSavings.filter(x => x.categoryId === categoryId && x.time <= endOfDay)
      this.savedBalance = movements.reduce((total, x) => total + HelperService.getSavingEffect(x), 0)
    } catch (e) {
      this.closesSaving.setValue(false)
      this.notificationService.error(e)
    }
  }

  protected save = async (): Promise<void> => {
    if (this.formGroup.invalid || this.saving) { return }
    const request: MovementModel = {
      type: this.formGroup.controls.type.value!,
      icon: this.formGroup.controls.icon.value!,
      categoryId: this.formGroup.controls.categoryId.value!,
      memorandum: this.formGroup.controls.memorandum.value!,
      amount: this.formGroup.controls.amount.value!,
      color: this.formGroup.controls.color.value!,
      backgroundColor: this.formGroup.controls.backgroundColor.value!,
      time: this.formGroup.controls.time.value!,
    }
    // Firestore rejects undefined fields, so the direction is only added to savings
    if (this.isSavingType()) {
      const direction = this.formGroup.controls.direction.value ?? SavingDirection.Deposit
      request.direction = direction
      if (direction === SavingDirection.Yield && this.formGroup.controls.isLoss.value) {
        request.amount = -Math.abs(request.amount)
      }
    }
    // Editing keeps the link with its fixed movement (the document is replaced as a whole)
    if (this.recurringLinked) {
      request.recurringId = this.updateMovement!.recurringId
    }
    // saving stays true until the screen closes, so a second tap cannot duplicate the movement
    this.saving = true
    const oldId = this.updateMovement?.id
    // A new fixed movement, also from an old movement that is not linked yet: the movement counts as loaded
    const closing = this.isClosing()
    // An ended saving does not repeat
    const recurringReference = !request.recurringId && this.formGroup.controls.repeats.value && !closing
      ? this.recurringMovementService.newReference()
      : undefined
    // What the saving earned (or lost) goes in as a yield of the same day, together with the withdrawal
    const closingYield = closing ? this.closingYield : undefined
    let yieldId: string | undefined
    if (recurringReference) {
      request.recurringId = recurringReference.id
    }
    let movementId: string
    try {
      if (this.updateMovement && request.type !== this.updateMovement.type) {
        // The type is part of the path, so the movement moves to the other collection in a single batch
        const batch = this.movementService.openBatch()
        const newReference = doc(this.movementService.getReference(request.type))
        batch.set(newReference, request)
        batch.delete(this.movementService.getMovementDocumentReferenceById(this.updateMovement.type, oldId!))
        await batch.commit()
        movementId = newReference.id
        this.movementService.deleteMovementForList(oldId!)
      } else if (this.updateMovement) {
        request.id = oldId
        await this.movementService.update(request)
        movementId = oldId!
        Object.assign(this.updateMovement, request, { date: new Date(request.time) })
      } else if (closingYield) {
        const batch = this.movementService.openBatch()
        const yieldReference = doc(this.movementService.getReference(request.type))
        const withdrawalReference = doc(this.movementService.getReference(request.type))
        batch.set(yieldReference, { ...request, direction: SavingDirection.Yield, amount: closingYield })
        batch.set(withdrawalReference, request)
        await batch.commit()
        yieldId = yieldReference.id
        movementId = withdrawalReference.id
      } else {
        movementId = (await this.movementService.create(request)).id
      }
      if (recurringReference) {
        await this.recurringMovementService.save({
          type: request.type,
          categoryId: request.categoryId,
          icon: request.icon,
          memorandum: request.memorandum ?? '',
          amount: Math.abs(request.amount),
          direction: request.direction,
          day: new Date(request.time).getDate(),
          active: true,
          relatedIds: this.formGroup.controls.relatedMovements.value ?? [],
          skippedMonths: [],
          createdAt: RecurringMovementService.startFrom(request.time)
        }, recurringReference)
      }
    } catch (e) {
      this.saving = false
      this.notificationService.error(e)
      return
    }
    try {
      await this.saveRelatedMovements(oldId, movementId, request.type)
      // The groups that follow the saving also get its yield
      if (yieldId) {
        await this.saveRelatedMovements(undefined, yieldId, request.type)
      }
      this.notificationService.message(`Movement was ${oldId ? 'updated' : 'created'}`)
    } catch (e) {
      // The movement is already saved: show the error and close instead of allowing a duplicate save
      this.notificationService.error(e)
    }
    this.exit(true)
  }

  private selectCategory = (category: CategoryModel): void => {
    this.formGroup.controls.icon.setValue(category.icon)
    this.formGroup.controls.categoryId.setValue(category.id)
    this.formGroup.controls.color.setValue(category.color ?? this.defaultColor)
    this.formGroup.controls.backgroundColor.setValue(category.backgroundColor ?? this.defaultBackgroundColor)
    if (!category.earnsInterest && this.formGroup.controls.direction.value === SavingDirection.Yield) {
      this.formGroup.controls.direction.setValue(SavingDirection.Deposit)
    }
  }

  // Each goal only where it is shown: savings, expenses, incomes or both (see HelperService.getRelatedMovementTypes)
  // The ones that already have the movement go first and are always there
  private getGroupsForType = (type: CategoryType | string): RelatedMovementModel[] => {
    const forType = this.groupsShownInMovement.filter(x => HelperService.getRelatedMovementTypes(HelperService.getRelatedProgressType(x))
      .some(y => y.toLowerCase() === String(type).toLowerCase()))
    return [...this.groupsOfMovement, ...forType.filter(x => !this.groupsOfMovement.some(y => y.id === x.id))]
  }

  private setDate = (date: Date): void => {
    const dateCopy = new Date(date.getTime())
    dateCopy.setHours(0, 0, 0, 0)
    this.formGroup.controls.date.setValue(dateCopy, { emitEvent: false })
    this.formGroup.controls.time.setValue(dateCopy.getTime())
  }

  private patchFormGroup = (movement: MovementModel): void => {
    this.currentCategories = HelperService.categoriesByType(this.categoryList, movement.type, this.getCategoryName)
    this.relatedMovements = this.getGroupsForType(movement.type)
    const currentCategory = this.currentCategories.find(x => x.id === movement.categoryId)
    const relatedMovementIds = this.relatedMovements.filter(x => x.related.map(y => y.id).includes(movement.id!)).map(x => x.id!)
    this.formGroup.patchValue({
      type: movement.type,
      // The current icon of the category: the movement may have been saved with an older one
      icon: currentCategory?.icon ?? movement.icon,
      categoryId: movement.categoryId,
      memorandum: movement.memorandum ?? '',
      date: movement.date,
      time: movement.date?.getTime(),
      amount: Math.abs(movement.amount),
      direction: movement.direction ?? SavingDirection.Deposit,
      isLoss: movement.direction === SavingDirection.Yield && movement.amount < 0,
      color: currentCategory && currentCategory.color ? currentCategory.color : this.defaultColor,
      backgroundColor: currentCategory && currentCategory.backgroundColor ? currentCategory.backgroundColor : this.defaultBackgroundColor,
      relatedMovements: relatedMovementIds
    })
  }

  // Each group is written once with its final list. Groups offered in the form follow the selection;
  // the others keep the movement if they had it (with the new id and type when the type changed).
  // A group left with only savings becomes a saving group, and one left without savings stops being one
  private saveRelatedMovements = async (oldId: string | undefined, newId: string, type: CategoryType): Promise<void> => {
    const groups = await firstValueFrom(this.relateMovementService.getAll().pipe(take(1)))
    const selectableIds = this.relatedMovements.map(x => x.id!)
    const selectedIds = this.formGroup.controls.relatedMovements.value ?? []
    const batch = this.relateMovementService.openBatch()
    let changes = 0
    groups.forEach(group => {
      const wasIncluded = !!oldId && group.related.some(x => x.id === oldId)
      const include = selectableIds.includes(group.id!) ? selectedIds.includes(group.id!) : wasIncluded
      const oldType = group.related.find(x => x.id === oldId)?.type
      if ((!wasIncluded && !include) || (wasIncluded && include && oldId === newId && oldType === type)) { return }
      const related = group.related.filter(x => x.id !== oldId).map(x => ({ id: x.id, type: x.type }))
      if (include) {
        related.push({ id: newId, type })
      }
      const progressType = HelperService.getProgressTypeFor(group, related)
      batch.update(this.relateMovementService.getReferenceById(group.id!), progressType === group.progressType ? { related } : { related, progressType })
      changes++
    })
    if (changes > 0) {
      await batch.commit()
    }
  }
}
