import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { TranslateService } from '@ngx-translate/core';
import { take } from 'rxjs';
import { SavingDirection } from '../../enums/saving-direction.enum';
import { NumberType } from '../../enums/number-type.enum';
import { CategoryModel } from '../../models/category.model';
import { MovementModel } from '../../models/movement.model';
import { MissingYieldModel, MoveToSavingPlanModel, MoveToSavingResultModel } from '../../models/move-to-saving.model';
import { SearchHelper } from '../../services/search.helper';
import { HelperService } from '../../services/helper.service';
import { MoveToSavingService } from '../../services/move-to-saving.service';
import { MergeCategoriesService } from '../../services/merge-categories.service';
import { NavigationService } from '../../services/navigation.service';
import { NotificationService } from '../../services/notification.service';
import { UserService } from '../../services/user.service';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';

type TypeFilter = 'all' | 'income' | 'expense' | 'saving'

// A row of the list: the category and, once selected, where its checked movements go
interface MoveRow {
  category: CategoryModel
  own: boolean
  // Looks like a saving loaded as an expense or income (only used when coming from the notice of the main screen)
  suggested: boolean
  selected: boolean
  target?: CategoryModel
  // Same type first, then the savings (for expenses and incomes)
  targets: { label: string, categories: CategoryModel[] }[]
  // What is typed in the search at the top of the "Move to" list
  targetSearch: string
  direction: SavingDirection
  // Undefined while it is being counted
  count?: number
  movements?: MovementModel[]
  // The movements that move now (all of them at first); the unchecked ones stay to move them later
  checked: Set<string>
  movementSearch: string
}

// "Mover movimientos": one screen to move the movements of any category, one by one or all of them:
// an expense to another expense or to a saving, an income to another income or to a saving, a saving to another saving.
// Expense ↔ income is not offered: it would turn money in into money out
// An origin category after moving: what it has left and what was done with it
interface LeftoverModel {
  category: CategoryModel
  own: boolean
  // Movements it still has (undefined while counting)
  count?: number
  state: 'shown' | 'hidden' | 'deleted'
  busy: boolean
}

@Component({
  selector: 'app-move-movements',
  templateUrl: './move-movements.component.html',
  styleUrls: ['./move-movements.component.scss']
})
export class MoveMovementsComponent implements OnInit {
  protected rows: MoveRow[] = []
  protected typeFilter: TypeFilter = 'all'
  protected types: TypeFilter[] = ['all', 'income', 'expense', 'saving']
  // Opened from the notice of the main screen: the categories that look like savings first
  protected savingMode = false
  protected showAll = true
  protected moving = false
  protected result?: MoveToSavingResultModel
  // The categories the movements came from, shown in the result
  protected leftovers: LeftoverModel[] = []
  protected directions = SavingDirection
  protected numberType = NumberType.English
  protected hidingEmpty = false
  protected noticeDismissed = false
  // What was moved while some movements stay to move them somewhere else
  protected partial?: MoveToSavingResultModel
  protected searchText = ''
  // Savings left below zero by the moved withdrawals: their yield can be loaded
  protected missingYields: MissingYieldModel[] = []
  protected addingYield = false
  // The list waits for every count, so empty categories never show up and then disappear
  protected counting = true
  private movedCategories: CategoryModel[] = []
  private readonly hiddenIds = new Set<string>()

  constructor(
    private readonly moveToSavingService: MoveToSavingService,
    private readonly mergeCategoriesService: MergeCategoriesService,
    private readonly userService: UserService,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly translateService: TranslateService,
    private readonly activatedRoute: ActivatedRoute,
    private readonly dialog: MatDialog
  ) { }

  ngOnInit(): void {
    this.numberType = this.userService.item?.userConfiguration.number ?? NumberType.English
    const params = this.activatedRoute.snapshot.queryParamMap
    this.savingMode = params.get('to') === 'saving'
    const type = (params.get('type') ?? '').toLowerCase()
    this.typeFilter = this.types.includes(type as TypeFilter) ? type as TypeFilter : 'all'
    const name = (x: CategoryModel) => this.translateService.instant(x.name) as string
    this.rows = this.userService.getAllCategories()
      .map(category => ({
        category,
        own: this.moveToSavingService.isOwn(category),
        suggested: this.savingMode && !HelperService.isSaving(category.type) && this.moveToSavingService.isSavingLike(category),
        selected: false,
        targets: [],
        targetSearch: '',
        direction: SavingDirection.Deposit,
        checked: new Set<string>(),
        movementSearch: ''
      }))
      // Suggested first (from the notice), then own ones, then the system ones; by name inside each
      .sort((a, b) => Number(b.suggested) - Number(a.suggested) || Number(b.own) - Number(a.own) || name(a.category).localeCompare(name(b.category)))
    this.noticeDismissed = this.moveToSavingService.isNoticeDismissed()
    this.countAll()
  }

  // Only categories with movements are listed; a count that fails leaves the category visible
  private countAll = async (): Promise<void> => {
    await Promise.all(this.rows.map(row => this.moveToSavingService.countMovements(row.category)
      .then(count => row.count = count)
      .catch(() => undefined)))
    this.counting = false
    if (this.savingMode) {
      this.showAll = !this.rows.some(x => x.suggested && x.count !== 0)
    }
  }

  protected typeOf = (category: CategoryModel): string =>
    HelperService.isSaving(category.type) ? 'saving' : HelperService.isExpense(category.type) ? 'expense' : 'income'

  // Categories already emptied are not listed; search looks in every category
  protected get visibleRows(): MoveRow[] {
    // A checked one stays even when it turns out empty, so it says so instead of disappearing
    const rows = this.rows.filter(x => (x.count !== 0 || x.selected) && (this.typeFilter === 'all' || this.typeOf(x.category) === this.typeFilter))
    const query = SearchHelper.parse(this.searchText)
    if (query.active) {
      return rows.filter(x => x.selected || SearchHelper.normalize(this.translateService.instant(x.category.name)).includes(query.text))
    }
    return this.showAll ? rows : rows.filter(x => x.suggested || x.selected)
  }

  protected get searching(): boolean {
    return SearchHelper.parse(this.searchText).active
  }

  protected get searchCount(): number {
    return this.visibleRows.length
  }

  // From the notice: suggested categories with nothing left to move can be hidden
  protected get emptyRows(): MoveRow[] {
    return this.rows.filter(x => x.suggested && x.count === 0 && x.category.active && !this.hiddenIds.has(x.category.id))
  }

  protected get emptyNames(): string {
    return this.emptyRows.map(x => this.translateService.instant(x.category.name)).join(', ')
  }

  protected hideEmpty = async (): Promise<void> => {
    if (this.hidingEmpty) { return }
    this.hidingEmpty = true
    const categories = this.emptyRows.map(x => x.category)
    try {
      await this.moveToSavingService.hideCategories(categories)
      categories.forEach(x => this.hiddenIds.add(x.id))
      this.notificationService.message('move-to-saving.hidden')
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.hidingEmpty = false
    }
  }

  protected get selectedRows(): MoveRow[] {
    return this.rows.filter(x => x.selected)
  }

  protected get totalMovements(): number {
    return this.selectedRows.reduce((total, x) => total + x.checked.size, 0)
  }

  protected get canMove(): boolean {
    const selected = this.selectedRows
    return !this.moving && selected.length > 0 && selected.every(x => x.target && x.movements !== undefined) && this.totalMovements > 0
  }

  // An expense or income that goes to a saving says what it is there: deposit, withdrawal or yield
  protected toSaving = (row: MoveRow): boolean =>
    !!row.target && HelperService.isSaving(row.target.type) && !HelperService.isSaving(row.category.type)

  protected canYield = (row: MoveRow): boolean => !!row.target?.earnsInterest

  protected toggleRow = (row: MoveRow): void => {
    row.selected = !row.selected
    if (!row.selected) { return }
    if (row.targets.length === 0) {
      row.targets = this.targetsOf(row.category)
    }
    row.target = row.target ?? this.suggestTarget(row)
    row.direction = this.moveToSavingService.suggestDirection(row.category, row.target)
    if (row.movements === undefined) {
      this.loadMovements(row).catch(e => {
        row.selected = false
        this.notificationService.error(e)
      })
    }
  }

  // The same type first; expenses and incomes can also go to a saving
  private targetsOf = (category: CategoryModel): { label: string, categories: CategoryModel[] }[] => {
    const name = (x: CategoryModel) => this.translateService.instant(x.name) as string
    const sameType = this.mergeCategoriesService.getTargets(category).sort((a, b) => name(a).localeCompare(name(b)))
    const groups = [{ label: 'move-to-saving.type.' + this.typeOf(category), categories: sameType }]
    if (!HelperService.isSaving(category.type)) {
      groups.push({ label: 'move-to-saving.type.saving', categories: this.moveToSavingService.getSavingCategories() })
    }
    return groups.filter(x => x.categories.length > 0)
  }

  // From the notice, a saving; otherwise the category of the same type with the most similar name, if any
  private suggestTarget = (row: MoveRow): CategoryModel | undefined => {
    if (row.suggested) {
      return this.moveToSavingService.suggestTarget(row.category, this.moveToSavingService.getSavingCategories())
    }
    const sameType = row.targets[0]?.categories ?? []
    return this.mergeCategoriesService.suggestTarget(row.category, sameType)
  }

  protected visibleMovements = (row: MoveRow): MovementModel[] => {
    const query = SearchHelper.parse(row.movementSearch)
    if (!query.active) { return row.movements ?? [] }
    const name = this.translateService.instant(row.category.name)
    return (row.movements ?? []).filter(x => SearchHelper.matchesMovement(query, x, name))
  }

  protected allChecked = (row: MoveRow): boolean => {
    const visible = this.visibleMovements(row)
    return visible.length > 0 && visible.every(x => row.checked.has(x.id!))
  }

  protected someChecked = (row: MoveRow): boolean =>
    !this.allChecked(row) && this.visibleMovements(row).some(x => row.checked.has(x.id!))

  // Checks or unchecks the ones shown (with a search, only the ones found)
  protected toggleAll = (row: MoveRow, check: boolean): void => {
    this.visibleMovements(row).forEach(x => check ? row.checked.add(x.id!) : row.checked.delete(x.id!))
  }

  protected toggleMovement = (row: MoveRow, movement: MovementModel): void => {
    if (!row.checked.delete(movement.id!)) {
      row.checked.add(movement.id!)
    }
  }

  protected trackById = (_: number, movement: MovementModel): string => movement.id!

  protected trackByLabel = (_: number, group: { label: string }): string => group.label

  protected restoreNotice = async (): Promise<void> => {
    try {
      const pending = await this.moveToSavingService.restoreNotice()
      this.noticeDismissed = false
      this.notificationService.message(pending ? 'move-to-saving.restored' : 'move-to-saving.restored-nothing')
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  // Every movement starts checked, the newest first
  private loadMovements = async (row: MoveRow): Promise<void> => {
    const movements = await this.moveToSavingService.getMovementsOf(row.category)
    row.movements = movements.sort((a, b) => b.time - a.time)
    row.count = row.movements.length
    row.checked = new Set(row.movements.map(x => x.id!))
  }

  // The "Move to" options that match its search, by the name the user sees
  protected filteredTargets = (row: MoveRow): { label: string, categories: CategoryModel[] }[] =>
    SearchHelper.filterCategoryGroups(row.targets, row.targetSearch, x => this.translateService.instant(x.name))

  protected selectTarget = (row: MoveRow, target: CategoryModel): void => {
    row.target = target
    if (this.toSaving(row)) {
      row.direction = this.moveToSavingService.suggestDirection(row.category, target)
    }
  }

  protected compareCategories = (a?: CategoryModel, b?: CategoryModel): boolean => a?.id === b?.id

  protected move = (): void => {
    if (!this.canMove) { return }
    const toSaving = this.selectedRows.some(this.toSaving)
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('move-to-saving.confirm-title'),
        message: this.translateService.instant(toSaving ? 'move-to-saving.confirm-message-saving' : 'move-to-saving.confirm-message', { count: this.totalMovements }),
        confirmText: 'move-to-saving.confirm-button'
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(confirmed => {
      if (confirmed) {
        this.runMove()
      }
    })
  }

  // After moving: each origin category with what it has left, to hide it, show it again or delete it (own and empty)
  private loadLeftovers = async (): Promise<void> => {
    this.leftovers = this.movedCategories.map(category => ({
      category,
      own: this.moveToSavingService.isOwn(category),
      state: category.active ? 'shown' : 'hidden',
      busy: false
    }))
    await Promise.all(this.leftovers.map(async item => {
      item.count = await this.moveToSavingService.countMovements(item.category).catch(() => undefined)
    }))
  }

  protected toggleLeftover = async (item: LeftoverModel): Promise<void> => {
    if (item.busy) { return }
    item.busy = true
    const show = item.state === 'hidden'
    try {
      await this.moveToSavingService.setCategoriesActive([item.category], show)
      item.state = show ? 'shown' : 'hidden'
      this.notificationService.message(show ? 'move-to-saving.shown-one' : 'move-to-saving.hidden-one', { name: this.translateService.instant(item.category.name) })
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      item.busy = false
    }
  }

  // Only own categories with no movements left; the server count is asked again just before
  protected deleteLeftover = (item: LeftoverModel): void => {
    if (item.busy) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('move-to-saving.delete-title'),
        message: this.translateService.instant('move-to-saving.delete-one-message', { name: this.translateService.instant(item.category.name) })
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(async (confirmed) => {
      if (!confirmed) { return }
      item.busy = true
      try {
        if (await this.moveToSavingService.deleteCategory(item.category)) {
          item.state = 'deleted'
          this.rows = this.rows.filter(x => x.category.id !== item.category.id)
          this.notificationService.message('move-to-saving.deleted-one', { name: this.translateService.instant(item.category.name) })
        } else {
          item.count = await this.moveToSavingService.countMovements(item.category).catch(() => item.count)
          this.notificationService.message('move-to-saving.delete-kept', { names: this.translateService.instant(item.category.name) }, 6000)
        }
      } catch (e) {
        this.notificationService.error(e)
      } finally {
        item.busy = false
      }
    })
  }

  protected addMissingYield = async (item: MissingYieldModel): Promise<void> => {
    if (this.addingYield) { return }
    this.addingYield = true
    try {
      await this.moveToSavingService.addMissingYield(item)
      this.missingYields = this.missingYields.filter(x => x !== item)
      this.notificationService.message('missing-yield.added')
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.addingYield = false
    }
  }

  protected toNames = (names: Set<string>): string => [...names].join(', ')

  protected exit = (): void => this.navigationService.back('/category')

  // The result of several moves of this screen, shown together at the end
  private merge = (previous: MoveToSavingResultModel | undefined, current: MoveToSavingResultModel): MoveToSavingResultModel => {
    if (!previous) { return current }
    current.movements += previous.movements
    previous.savingGroups.forEach(x => current.savingGroups.add(x))
    previous.mixedGroups.forEach(x => current.mixedGroups.add(x))
    return current
  }

  private runMove = async (): Promise<void> => {
    this.moving = true
    const selected = this.selectedRows.filter(x => x.checked.size > 0)
    const savingPlans: MoveToSavingPlanModel[] = selected.filter(this.toSaving)
      .map(x => ({ category: x.category, target: x.target!, direction: x.direction, movementIds: new Set(x.checked) }))
    const sameTypePlans = selected.filter(x => !this.toSaving(x))
      .map(x => ({ category: x.category, target: x.target!, movementIds: new Set(x.checked) }))
    try {
      const moved = savingPlans.length > 0 ? await this.moveToSavingService.migrate(savingPlans) : new MoveToSavingResultModel()
      moved.movements += sameTypePlans.length > 0 ? await this.mergeCategoriesService.merge(sameTypePlans) : 0
      const movedNow = moved.movements
      const result = this.merge(this.partial, moved)
      this.movedCategories = [...new Set([...this.movedCategories, ...selected.map(x => x.category)])]
      // Savings left below zero by a moved withdrawal
      const savingIds = new Set(savingPlans.flatMap(x => [...(x.movementIds ?? [])]))
      if (savingIds.size > 0) {
        this.moveToSavingService.findMissingYields(savingIds)
          .then(items => this.missingYields = [...this.missingYields.filter(x => !items.some(y => y.name === x.name)), ...items])
          .catch(() => undefined)
      }
      // The unchecked movements stay: the list is refreshed to move them somewhere else
      await Promise.all(selected.map(x => this.loadMovements(x)))
      selected.filter(x => x.count === 0).forEach(x => x.selected = false)
      if (selected.some(x => (x.count ?? 0) > 0)) {
        this.partial = result
        this.notificationService.message('move-to-saving.partial-done', { count: movedNow }, 5000)
      } else {
        this.partial = undefined
        this.result = result
        this.loadLeftovers()
      }
      // Once something went to a saving, the main screen stops suggesting it
      if (savingPlans.length > 0 && !this.userService.item?.userConfiguration.moveToSavingDismissed) {
        await this.moveToSavingService.dismissNotice().catch(() => undefined)
      }
    } catch (e) {
      // Running it again continues with what was not moved yet
      this.notificationService.error(e)
      selected.forEach(x => x.movements = undefined)
      selected.forEach(x => this.loadMovements(x).catch(() => undefined))
    } finally {
      this.moving = false
    }
  }
}
