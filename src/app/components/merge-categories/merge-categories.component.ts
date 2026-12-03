import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { TranslateService } from '@ngx-translate/core';
import { take } from 'rxjs';
import { CategoryType } from '../../enums/category-type.enum';
import { CategoryModel } from '../../models/category.model';
import { MergeCategoriesService, MergeCategoryPlanModel } from '../../services/merge-categories.service';
import { NavigationService } from '../../services/navigation.service';
import { NotificationService } from '../../services/notification.service';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';

// An own category and, once checked, the category its movements go to
interface MergeRow {
  category: CategoryModel
  selected: boolean
  target?: CategoryModel
  targets: CategoryModel[]
  // Undefined while it is being counted
  count?: number
}

// "Super (mía)" was created before "Supermercado" existed: its movements go there and the own one can be deleted
@Component({
  selector: 'app-merge-categories',
  templateUrl: './merge-categories.component.html',
  styleUrls: ['./merge-categories.component.scss']
})
export class MergeCategoriesComponent implements OnInit {
  protected categoryType = CategoryType
  protected type: CategoryType = CategoryType.expense
  protected rows: MergeRow[] = []
  protected merging = false
  // Movements moved in this visit, and the categories they came from
  protected moved?: number
  protected mergedCategories: CategoryModel[] = []
  protected deleting = false
  protected deleted = false

  constructor(
    private readonly mergeCategoriesService: MergeCategoriesService,
    private readonly activatedRoute: ActivatedRoute,
    private readonly navigationService: NavigationService,
    private readonly notificationService: NotificationService,
    private readonly translateService: TranslateService,
    private readonly dialog: MatDialog
  ) { }

  ngOnInit(): void {
    const queryType = this.activatedRoute.snapshot.queryParamMap.get('type')
    this.type = Object.values(CategoryType).find(x => x.toLowerCase() === queryType?.toLowerCase()) ?? CategoryType.expense
    this.loadRows()
  }

  protected changeType = (type: CategoryType): void => {
    this.type = type
    this.loadRows()
  }

  protected get selectedRows(): MergeRow[] {
    return this.rows.filter(x => x.selected)
  }

  protected get totalMovements(): number {
    return this.selectedRows.reduce((total, x) => total + (x.count ?? 0), 0)
  }

  protected get canMerge(): boolean {
    const selected = this.selectedRows
    return !this.merging && selected.length > 0 && selected.every(x => x.target && x.count !== undefined)
  }

  protected toggleRow = (row: MergeRow): void => {
    row.selected = !row.selected
    if (row.selected) {
      row.target = row.target ?? this.mergeCategoriesService.suggestTarget(row.category, row.targets)
    }
  }

  protected compareCategories = (a?: CategoryModel, b?: CategoryModel): boolean => a?.id === b?.id

  protected merge = (): void => {
    if (!this.canMerge) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('merge-messages.confirm-title'),
        message: this.translateService.instant('merge-messages.confirm-message', { count: this.totalMovements }),
        confirmText: 'merge-messages.confirm-button'
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(confirmed => {
      if (confirmed) {
        this.runMerge()
      }
    })
  }

  protected deleteMerged = (): void => {
    if (this.deleting) { return }
    const names = this.mergedCategories.map(x => this.translateService.instant(x.name)).join(', ')
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('merge-messages.delete-title'),
        message: this.translateService.instant('merge-messages.delete-message', { names })
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(async (confirmed) => {
      if (!confirmed) { return }
      this.deleting = true
      try {
        const kept = await this.mergeCategoriesService.deleteCategories(this.mergedCategories)
        this.deleted = true
        this.removeDeletedRows()
        if (kept.length > 0) {
          this.notificationService.message(this.translateService.instant('move-to-saving.delete-kept', { names: kept.map(x => this.translateService.instant(x)).join(', ') }), undefined, 6000)
        } else {
          this.notificationService.message('move-to-saving.deleted')
        }
      } catch (e) {
        this.notificationService.error(e)
      } finally {
        this.deleting = false
      }
    })
  }

  // A category without movements can be deleted right from its row
  protected deleteRow = (row: MergeRow): void => {
    if (this.deleting || row.count !== 0) { return }
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translateService.instant('merge-messages.delete-title'),
        message: this.translateService.instant('merge-messages.delete-message', { names: this.name(row.category) })
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(async (confirmed) => {
      if (!confirmed) { return }
      this.deleting = true
      try {
        const kept = await this.mergeCategoriesService.deleteCategories([row.category])
        if (kept.length > 0) {
          this.notificationService.message(this.translateService.instant('move-to-saving.delete-kept', { names: this.name(row.category) }), undefined, 6000)
          this.count(row)
        } else {
          this.notificationService.message('merge-messages.deleted-one')
          this.removeDeletedRows()
        }
      } catch (e) {
        this.notificationService.error(e)
      } finally {
        this.deleting = false
      }
    })
  }

  // The deleted categories leave the cache of the user: the list follows it
  private removeDeletedRows = (): void => {
    const ids = new Set(this.mergeCategoriesService.getOwnCategories(this.type).map(x => x.id))
    this.rows = this.rows.filter(x => ids.has(x.category.id))
    this.mergedCategories = this.mergedCategories.filter(x => ids.has(x.id))
  }

  protected exit = (): void => this.navigationService.back('/category')

  private loadRows = (): void => {
    this.rows = this.mergeCategoriesService.getOwnCategories(this.type)
      .sort((a, b) => this.name(a).localeCompare(this.name(b)))
      .map(category => ({ category, selected: false, targets: this.sortTargets(this.mergeCategoriesService.getTargets(category)) }))
    this.rows.forEach(row => this.count(row))
  }

  private count = (row: MergeRow): void => {
    row.count = undefined
    this.mergeCategoriesService.getMovementsOf(row.category)
      .then(movements => row.count = movements.length)
      .catch(e => {
        row.selected = false
        this.notificationService.error(e)
      })
  }

  private runMerge = async (): Promise<void> => {
    this.merging = true
    const selected = this.selectedRows
    const plans: MergeCategoryPlanModel[] = selected.map(x => ({ category: x.category, target: x.target! }))
    try {
      this.moved = (this.moved ?? 0) + await this.mergeCategoriesService.merge(plans)
      this.mergedCategories = [...new Set([...this.mergedCategories, ...plans.map(x => x.category)])]
      this.deleted = false
      selected.forEach(x => {
        x.selected = false
        this.count(x)
      })
    } catch (e) {
      // Running it again moves what is left
      this.notificationService.error(e)
      selected.forEach(x => this.count(x))
    } finally {
      this.merging = false
    }
  }

  private sortTargets = (targets: CategoryModel[]): CategoryModel[] =>
    targets.sort((a, b) => this.name(a).localeCompare(this.name(b)))

  private name = (category: CategoryModel): string => this.translateService.instant(category.name)
}
