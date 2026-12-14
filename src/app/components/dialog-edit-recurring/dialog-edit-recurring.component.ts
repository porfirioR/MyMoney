import { Component, Inject, OnInit } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { MatLegacyDialogRef as MatDialogRef, MAT_LEGACY_DIALOG_DATA as MAT_DIALOG_DATA } from '@angular/material/legacy-dialog';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, take } from 'rxjs';
import { CategoryType } from '../../enums/category-type.enum';
import { SavingDirection } from '../../enums/saving-direction.enum';
import { CategoryModel } from '../../models/category.model';
import { RecurringMovementModel } from '../../models/recurring-movement.model';
import { RelatedMovementModel } from '../../models/related-movement.model';
import { HelperService } from '../../services/helper.service';
import { NotificationService } from '../../services/notification.service';
import { RecurringMovementService } from '../../services/recurring-movement.service';
import { RelatedMovementService } from '../../services/related-movement.service';
import { SearchHelper } from '../../services/search.helper';
import { UserService } from '../../services/user.service';

// Everything of a fixed movement: type, category, amount, day, description and goals.
// The change applies to the next months: the movements already loaded keep what they had
@Component({
  selector: 'app-dialog-edit-recurring',
  templateUrl: './dialog-edit-recurring.component.html',
  styleUrls: ['./dialog-edit-recurring.component.scss']
})
export class DialogEditRecurringComponent implements OnInit {
  protected days = Array.from({ length: 31 }, (_, i) => i + 1)
  protected remindDaysBefore = RecurringMovementService.remindDaysBefore
  protected categoryType = CategoryType
  protected savingDirection = SavingDirection
  protected mask = 'separator.0'
  protected thousandSeparator = '.'
  protected saving = false
  // Every category, grouped by type (the chosen type first): picking one of another type changes the type
  protected categoryGroups: { type: CategoryType, categories: CategoryModel[] }[] = []
  // What is typed in the search at the top of the category list
  protected categoryText = ''
  // Goals that can take the movements of this type, plus the ones it already had
  protected goals: RelatedMovementModel[] = []
  private allGoals: RelatedMovementModel[] = []
  private readonly allCategories: CategoryModel[]
  protected formGroup = new FormGroup({
    type: new FormControl<CategoryType>(this.data.type, { nonNullable: true }),
    categoryId: new FormControl(this.data.categoryId, { nonNullable: true, validators: Validators.required }),
    direction: new FormControl<SavingDirection>(this.data.direction ?? SavingDirection.Deposit, { nonNullable: true }),
    memorandum: new FormControl(this.data.memorandum ?? '', Validators.maxLength(50)),
    amount: new FormControl<number | null>(this.data.amount, [Validators.required, Validators.min(1), Validators.max(999999999999)]),
    day: new FormControl(this.data.day, Validators.required),
    relatedIds: new FormControl<string[]>(this.data.relatedIds ?? [], { nonNullable: true }),
  })

  // The categories that match the search, by the name the user sees
  protected get visibleCategoryGroups(): { type: CategoryType, categories: CategoryModel[] }[] {
    return SearchHelper.filterCategoryGroups(this.categoryGroups, this.categoryText, x => this.translate.instant(x.name))
  }

  protected trackByType = (_: number, group: { type: CategoryType }): string => group.type

  constructor(
    private readonly dialogRef: MatDialogRef<DialogEditRecurringComponent, boolean>,
    @Inject(MAT_DIALOG_DATA) private readonly data: RecurringMovementModel,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly relatedMovementService: RelatedMovementService,
    private readonly notificationService: NotificationService,
    private readonly translate: TranslateService,
    userService: UserService
  ) {
    [this.mask, this.thousandSeparator] = HelperService.getMarkValues(userService.item!.userConfiguration)
    // Hidden categories too: the fixed movement may use one, and it must still be shown
    this.allCategories = userService.getAllCategories()
  }

  async ngOnInit(): Promise<void> {
    this.setCategories(this.data.type)
    // A category of another type (e.g. "Programado" while it says Gasto) brings its type along
    this.formGroup.controls.categoryId.valueChanges.subscribe(id => {
      const category = this.allCategories.find(x => x.id === id)
      if (category && category.type !== this.formGroup.controls.type.value) {
        this.formGroup.controls.type.setValue(category.type)
      }
    })
    this.formGroup.controls.type.valueChanges.subscribe(type => {
      this.setCategories(type)
      // The type buttons: the category of the other type does not fit, the first one of the new type
      if (this.selectedCategory?.type !== type) {
        this.formGroup.controls.categoryId.setValue(this.categoryGroups[0]?.categories[0]?.id ?? '', { emitEvent: false })
      }
      this.setGoals(type)
      // Goals that cannot take this type are unchecked (the ones it already had stay offered)
      const ids = this.goals.map(x => x.id!)
      this.formGroup.controls.relatedIds.setValue(this.formGroup.controls.relatedIds.value.filter(x => ids.includes(x)))
    })
    try {
      this.allGoals = await firstValueFrom(this.relatedMovementService.getAll().pipe(take(1)))
      this.setGoals(this.data.type)
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  protected get isSaving(): boolean {
    return HelperService.isSaving(this.formGroup.controls.type.value)
  }

  protected get selectedCategory(): CategoryModel | undefined {
    return this.allCategories.find(x => x.id === this.formGroup.controls.categoryId.value)
  }

  // Active categories of every type, the chosen type first; the current one even if it is hidden
  private setCategories = (type: CategoryType): void => {
    const active = this.allCategories.filter(x => x.active !== false || x.id === this.data.categoryId)
    const types = [type, ...[CategoryType.expense, CategoryType.income, CategoryType.saving].filter(x => x !== type)]
    this.categoryGroups = types
      .map(x => ({ type: x, categories: HelperService.categoriesByType(active, x, (name) => this.translate.instant(name)) }))
      .filter(x => x.categories.length > 0)
  }

  // Goals shown in Movements and not finished whose kind takes this type, and the ones it already had
  private setGoals = (type: CategoryType): void => {
    const own = this.allGoals.filter(x => (this.data.relatedIds ?? []).includes(x.id!))
    const forType = this.allGoals.filter(x => x.showInUpsertMovement && !x.finishedAt
      && HelperService.getRelatedMovementTypes(HelperService.getRelatedProgressType(x)).some(y => y.toLowerCase() === type.toLowerCase()))
    this.goals = [...own, ...forType.filter(x => !own.some(y => y.id === x.id))]
  }

  protected save = async (): Promise<void> => {
    if (this.formGroup.invalid || this.saving) { return }
    this.saving = true
    const value = this.formGroup.getRawValue()
    const category = this.selectedCategory
    const recurring: RecurringMovementModel = {
      ...this.data,
      type: value.type,
      categoryId: value.categoryId,
      icon: category?.icon ?? this.data.icon,
      memorandum: (value.memorandum ?? '').trim(),
      amount: Math.abs(Number(value.amount)),
      day: Number(value.day),
      relatedIds: value.relatedIds
    }
    // Only savings say what happens with the money
    if (HelperService.isSaving(value.type)) {
      recurring.direction = value.direction
    } else {
      delete recurring.direction
    }
    try {
      await this.recurringMovementService.save(recurring)
      this.notificationService.message('recurring-messages.updated')
      this.dialogRef.close(true)
    } catch (e) {
      this.saving = false
      this.notificationService.error(e)
    }
  }

  protected cancel = (): void => this.dialogRef.close(false)
}
