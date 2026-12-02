import { Component, OnInit } from '@angular/core';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { TranslateService } from '@ngx-translate/core';
import { take } from 'rxjs';
import { SavingDirection } from '../../enums/saving-direction.enum';
import { NumberType } from '../../enums/number-type.enum';
import { CategoryModel } from '../../models/category.model';
import { MovementModel } from '../../models/movement.model';
import { MoveToSavingPlanModel, MoveToSavingResultModel } from '../../models/move-to-saving.model';
import { SearchHelper } from '../../services/search.helper';
import { HelperService } from '../../services/helper.service';
import { MoveToSavingService } from '../../services/move-to-saving.service';
import { NavigationService } from '../../services/navigation.service';
import { NotificationService } from '../../services/notification.service';
import { UserService } from '../../services/user.service';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR } from '../../constants/category.constants';

// A row of the list: the category and, once selected, where its movements go
interface MoveToSavingRow {
  category: CategoryModel
  suggested: boolean
  selected: boolean
  target?: CategoryModel
  direction: SavingDirection
  // Undefined while it is being counted
  count?: number
  movements?: MovementModel[]
  // The movements that move now (all of them at first); the unchecked ones stay for another saving
  checked: Set<string>
  movementSearch: string
}

@Component({
  selector: 'app-move-to-saving',
  templateUrl: './move-to-saving.component.html',
  styleUrls: ['./move-to-saving.component.scss']
})
export class MoveToSavingComponent implements OnInit {
  protected rows: MoveToSavingRow[] = []
  protected savingCategories: CategoryModel[] = []
  protected showAll = false
  protected moving = false
  protected result?: MoveToSavingResultModel
  protected hidingOld = false
  protected oldHidden = false
  protected deletingOld = false
  protected oldDeleted = false
  protected directions = SavingDirection
  protected numberType = NumberType.English
  protected defaultColor = DEFAULT_ICON_COLOR
  protected defaultBackgroundColor = DEFAULT_BACKGROUND_COLOR
  protected hidingEmpty = false
  protected noticeDismissed = false
  // What was moved while some movements stay to move them to another saving
  protected partial?: MoveToSavingResultModel
  // Local search by name in the list of categories
  protected searchText = ''
  private movedCategories: CategoryModel[] = []
  // Empty categories hidden from this screen
  private readonly hiddenIds = new Set<string>()

  constructor(
    private readonly moveToSavingService: MoveToSavingService,
    private readonly userService: UserService,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly translateService: TranslateService,
    private readonly dialog: MatDialog
  ) { }

  ngOnInit(): void {
    this.numberType = this.userService.item?.userConfiguration.number ?? NumberType.English
    this.savingCategories = this.moveToSavingService.getSavingCategories()
    this.rows = this.moveToSavingService.getCandidates().map(category => ({
      category,
      suggested: this.moveToSavingService.isSavingLike(category),
      selected: false,
      direction: SavingDirection.Deposit,
      checked: new Set(),
      movementSearch: ''
    }))
    this.noticeDismissed = this.moveToSavingService.isNoticeDismissed()
    // Without suggestions every category is shown, so the user can still choose
    this.showAll = !this.rows.some(x => x.suggested)
    this.countSuggested()
  }

  // Categories already moved (or never used) have nothing to move: they are not listed,
  // and the active ones are offered to be hidden
  protected get visibleRows(): MoveToSavingRow[] {
    const rows = this.rows.filter(x => !this.isEmpty(x))
    const query = SearchHelper.parse(this.searchText)
    if (query.active) {
      // Searching looks in every category, also the ones not suggested; numbers are searched in the name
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

  protected get emptyRows(): MoveToSavingRow[] {
    return this.rows.filter(x => x.suggested && this.isEmpty(x) && x.category.active && !this.hiddenIds.has(x.category.id))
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

  private isEmpty = (row: MoveToSavingRow): boolean => row.count === 0

  // The suggested ones are a few: counting them first tells which ones still have something to move
  private countSuggested = async (): Promise<void> => {
    await Promise.all(this.rows.filter(x => x.suggested).map(row =>
      this.loadMovements(row).catch(() => undefined)
    ))
    if (!this.rows.some(x => x.suggested && !this.isEmpty(x))) {
      this.showAll = true
    }
  }

  protected get selectedRows(): MoveToSavingRow[] {
    return this.rows.filter(x => x.selected)
  }

  protected get totalMovements(): number {
    return this.selectedRows.reduce((total, x) => total + x.checked.size, 0)
  }

  protected get canMove(): boolean {
    const selected = this.selectedRows
    return !this.moving && selected.length > 0 && selected.every(x => x.target && x.count !== undefined) && this.totalMovements > 0
  }

  // Every direction fits any category: an "Ahorro" expense category may also hold withdrawals
  protected canYield = (row: MoveToSavingRow): boolean => !!row.target?.earnsInterest

  protected isExpense = (category: CategoryModel): boolean => HelperService.isExpense(category.type)


  protected toggleRow = (row: MoveToSavingRow): void => {
    row.selected = !row.selected
    if (!row.selected) { return }
    row.target = row.target ?? this.moveToSavingService.suggestTarget(row.category, this.savingCategories)
    row.direction = this.moveToSavingService.suggestDirection(row.category, row.target)
    if (row.count === undefined) {
      this.loadMovements(row).catch(e => {
        row.selected = false
        this.notificationService.error(e)
      })
    }
  }

  // The search of the movement list: description, category or amount
  protected visibleMovements = (row: MoveToSavingRow): MovementModel[] => {
    const query = SearchHelper.parse(row.movementSearch)
    if (!query.active) { return row.movements ?? [] }
    const name = this.translateService.instant(row.category.name)
    return (row.movements ?? []).filter(x => SearchHelper.matchesMovement(query, x, name))
  }

  protected allChecked = (row: MoveToSavingRow): boolean => {
    const visible = this.visibleMovements(row)
    return visible.length > 0 && visible.every(x => row.checked.has(x.id!))
  }

  protected someChecked = (row: MoveToSavingRow): boolean =>
    !this.allChecked(row) && this.visibleMovements(row).some(x => row.checked.has(x.id!))

  // Checks or unchecks the ones shown (with a search, only the ones found)
  protected toggleAll = (row: MoveToSavingRow): void => {
    const check = !this.allChecked(row)
    this.visibleMovements(row).forEach(x => check ? row.checked.add(x.id!) : row.checked.delete(x.id!))
  }

  protected toggleMovement = (row: MoveToSavingRow, movement: MovementModel): void => {
    if (!row.checked.delete(movement.id!)) {
      row.checked.add(movement.id!)
    }
  }

  protected trackById = (_: number, movement: MovementModel): string => movement.id!

  protected restoreNotice = async (): Promise<void> => {
    try {
      await this.moveToSavingService.restoreNotice()
      this.noticeDismissed = false
      this.notificationService.message('move-to-saving.restored')
    } catch (e) {
      this.notificationService.error(e)
    }
  }

  // Every movement starts checked
  private loadMovements = async (row: MoveToSavingRow): Promise<void> => {
    row.movements = await this.moveToSavingService.getMovementsOf(row.category)
    row.count = row.movements.length
    row.checked = new Set(row.movements.map(x => x.id!))
  }

  protected selectTarget = (row: MoveToSavingRow, target: CategoryModel): void => {
    row.target = target
    if (row.direction === SavingDirection.Yield && !this.canYield(row)) {
      row.direction = SavingDirection.Withdrawal
    }
  }

  protected compareCategories = (a?: CategoryModel, b?: CategoryModel): boolean => a?.id === b?.id

  protected move = (): void => {
    if (!this.canMove) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('move-to-saving.confirm-title'),
        message: this.translateService.instant('move-to-saving.confirm-message', { count: this.totalMovements }),
        confirmText: 'move-to-saving.confirm-button'
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(confirmed => {
      if (confirmed) {
        this.runMigration()
      }
    })
  }

  protected hideOldCategories = async (): Promise<void> => {
    if (this.hidingOld) { return }
    this.hidingOld = true
    try {
      await this.moveToSavingService.hideCategories(this.movedCategories.filter(x => x.active))
      this.oldHidden = true
      this.notificationService.message('move-to-saving.hidden')
    } catch (e) {
      this.notificationService.error(e)
    } finally {
      this.hidingOld = false
    }
  }

  protected get hasActiveOldCategories(): boolean {
    return this.movedCategories.some(x => x.active)
  }

  // System categories are shared by every user: only own ones can be deleted
  protected get hasOwnOldCategories(): boolean {
    return !this.oldDeleted && this.movedCategories.some(this.moveToSavingService.isOwn)
  }

  protected deleteOldCategories = (): void => {
    if (this.deletingOld) { return }
    const names = this.movedCategories.filter(this.moveToSavingService.isOwn).map(x => this.translateService.instant(x.name)).join(', ')
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('move-to-saving.delete-title'),
        message: this.translateService.instant('move-to-saving.delete-message', { names })
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(async (confirmed) => {
      if (!confirmed) { return }
      this.deletingOld = true
      try {
        const kept = await this.moveToSavingService.deleteCategories(this.movedCategories)
        this.oldDeleted = true
        if (kept.length > 0) {
          this.notificationService.message(this.translateService.instant('move-to-saving.delete-kept', { names: kept.map(x => this.translateService.instant(x)).join(', ') }), undefined, 6000)
        } else {
          this.notificationService.message('move-to-saving.deleted')
        }
      } catch (e) {
        this.notificationService.error(e)
      } finally {
        this.deletingOld = false
      }
    })
  }

  protected toNames = (names: Set<string>): string => [...names].join(', ')

  // The result of several moves of this screen, shown together at the end
  private merge = (previous: MoveToSavingResultModel | undefined, current: MoveToSavingResultModel): MoveToSavingResultModel => {
    if (!previous) { return current }
    current.movements += previous.movements
    previous.savingGroups.forEach(x => current.savingGroups.add(x))
    previous.mixedGroups.forEach(x => current.mixedGroups.add(x))
    return current
  }

  protected exit = (): void => this.navigationService.back('/category')

  private runMigration = async (): Promise<void> => {
    this.moving = true
    const selected = this.selectedRows
    const plans: MoveToSavingPlanModel[] = selected
      .filter(x => x.checked.size > 0)
      .map(x => ({ category: x.category, target: x.target!, direction: x.direction, movementIds: new Set(x.checked) }))
    try {
      const result = this.merge(this.partial, await this.moveToSavingService.migrate(plans))
      this.movedCategories = [...new Set([...this.movedCategories, ...plans.map(x => x.category)])]
      // The unchecked movements stay: the list is refreshed to move them to another saving
      await Promise.all(selected.map(x => this.loadMovements(x)))
      selected.filter(x => x.count === 0).forEach(x => x.selected = false)
      if (selected.some(x => (x.count ?? 0) > 0)) {
        this.partial = result
        this.notificationService.message(this.translateService.instant('move-to-saving.partial-done', { count: result.movements }))
      } else {
        this.partial = undefined
        this.result = result
      }
      // Once something was moved, the main screen stops suggesting it
      if (!this.userService.item?.userConfiguration.moveToSavingDismissed) {
        await this.moveToSavingService.dismissNotice().catch(() => undefined)
      }
    } catch (e) {
      // Running it again continues with what was not moved yet
      this.notificationService.error(e)
      selected.forEach(x => x.count = undefined)
      selected.forEach(x => this.loadMovements(x).catch(() => undefined))
    } finally {
      this.moving = false
    }
  }
}
