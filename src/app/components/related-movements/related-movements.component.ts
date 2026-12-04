import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { MatLegacyDialog as MatDialog } from '@angular/material/legacy-dialog';
import { TranslateService } from '@ngx-translate/core';
import { Observable, combineLatest, map, of, switchMap, take } from 'rxjs';
import { RelatedMovementModel } from '../../models/related-movement.model';
import { RelatedMovementSummaryModel } from '../../models/related-movement-summary.model';
import { MovementModel } from '../../models/movement.model';
import { MissingYieldModel } from '../../models/move-to-saving.model';
import { RelatedMovementService } from '../../services/related-movement.service';
import { MovementService } from '../../services/movement.service';
import { UserService } from '../../services/user.service';
import { HelperService } from '../../services/helper.service';
import { NotificationService } from '../../services/notification.service';
import { MoveToSavingService } from '../../services/move-to-saving.service';
import { NumberType } from '../../enums/number-type.enum';
import { LanguageType } from '../../enums/language-type.enum';
import { RelatedProgressType } from '../../enums/related-progress-type.enum';
import { DialogDeleteComponent } from '../dialog-delete/dialog-delete.component';

// Each group as a card with its main number in words; a tap opens the group with its movements
@Component({
  selector: 'app-related-movements',
  templateUrl: './related-movements.component.html',
  styleUrls: ['./related-movements.component.scss']
})
export class RelatedMovementsComponent implements OnInit {
  protected loading = true
  protected relatedMovements: RelatedMovementModel[] = []
  protected summaries = new Map<string, RelatedMovementSummaryModel>()
  protected numberType = NumberType.English
  protected language = LanguageType.English
  // Finished groups stay at the end, folded until the user asks to see them
  protected showFinished = false
  protected addingYield = false
  private missingYields = new Map<string, MissingYieldModel | undefined>()
  private mixed = new Set<string>()

  constructor(
    private readonly relatedMovementsService: RelatedMovementService,
    private readonly dialog: MatDialog,
    private readonly translate: TranslateService,
    private readonly notificationService: NotificationService,
    private readonly movementService: MovementService,
    private readonly userService: UserService,
    private readonly moveToSavingService: MoveToSavingService,
    private readonly router: Router
  ) { }

  // All movements are loaded upfront so every card shows its real progress
  ngOnInit(): void {
    combineLatest([
      this.userService.getUserConfiguration$().pipe(take(1)),
      this.relatedMovementsService.getAll().pipe(take(1))
    ]).pipe(switchMap(([configuration, relatedMovements]) => {
      this.numberType = configuration.number
      this.language = configuration.language
      this.relatedMovements = relatedMovements
      return relatedMovements.length ? combineLatest(relatedMovements.map(this.getMovements)) : of([])
    })).subscribe({
      next: (movementLists) => {
        movementLists.forEach((movements, i) => this.setMovements(this.relatedMovements[i], movements))
        this.sortGroups()
        this.loading = false
      }, error: (e) => {
        this.loading = false
        this.notificationService.error(e)
      }
    })
  }

  protected open = (related: RelatedMovementModel): void => {
    this.router.navigate(['related-movements', 'update', related.id])
  }

  protected typeOf = (related: RelatedMovementModel): RelatedProgressType => HelperService.getRelatedProgressType(related)

  protected iconOf = (related: RelatedMovementModel): string => HelperService.getRelatedIcon(this.typeOf(related))

  // "expense", "income", "saving": the tags of the movements where the goal is shown
  protected shownIn = (related: RelatedMovementModel): string[] =>
    HelperService.getRelatedMovementTypes(this.typeOf(related)).map(x => x.toLowerCase())

  protected missingYield = (related: RelatedMovementModel): MissingYieldModel | undefined => this.missingYields.get(related.id!)

  // Savings next to incomes or expenses: the progress only counts one kind, so the card says it
  protected isMixed = (related: RelatedMovementModel): boolean => this.mixed.has(related.id!)

  protected get finishedCount(): number {
    return this.relatedMovements.filter(x => x.finishedAt).length
  }

  // The open ones and, when asked, the finished ones after them
  protected get visibleGroups(): RelatedMovementModel[] {
    return this.showFinished ? this.relatedMovements : this.relatedMovements.filter(x => !x.finishedAt)
  }

  // Draws the "Finished" title over the first finished group
  protected isFirstFinished = (index: number): boolean => {
    const groups = this.visibleGroups
    return !!groups[index].finishedAt && (index === 0 || !groups[index - 1].finishedAt)
  }

  protected trackByRelated = (_: number, related: RelatedMovementModel): string => related.id!

  protected setFinished = (related: RelatedMovementModel, finished: boolean): void => {
    this.relatedMovementsService.setFinished(related.id!, finished).then(() => {
      related.finishedAt = finished ? Date.now() : undefined
      if (finished) {
        this.missingYields.delete(related.id!)
      }
      this.sortGroups()
      this.notificationService.message(finished ? 'related-movement-messages.finished' : 'related-movement-messages.reopened')
    }).catch((e) => this.notificationService.error(e))
  }

  // Offered (or not) as an option when creating or editing a movement
  protected setShownInMovement = (related: RelatedMovementModel, shown: boolean): void => {
    this.relatedMovementsService.updateFields(related.id!, { showInUpsertMovement: shown }).then(() => {
      related.showInUpsertMovement = shown
      this.notificationService.message(shown ? 'groups.shown' : 'groups.hidden')
    }).catch((e) => this.notificationService.error(e))
  }

  protected addMissingYield = (related: RelatedMovementModel, item: MissingYieldModel): void => {
    if (this.addingYield) { return }
    this.addingYield = true
    this.moveToSavingService.addMissingYield(item).then(() => {
      this.notificationService.message('missing-yield.added')
      this.reload(related)
    }).catch((e) => this.notificationService.error(e)).finally(() => this.addingYield = false)
  }

  protected deleteRelatedMovement = (related: RelatedMovementModel): void => {
    const dialogRef = this.dialog.open(DialogDeleteComponent, {
      width: '350px',
      data: {
        title: this.translate.instant('related-movement-messages.title-delete'),
        message: this.translate.instant('related-movement-messages.question-delete')
      }
    })
    dialogRef.afterClosed().pipe(take(1)).subscribe(result => {
      if (!result) { return }
      this.relatedMovementsService.delete(related.id!).then(() => {
        this.relatedMovements = this.relatedMovements.filter(x => x.id !== related.id)
        this.summaries.delete(related.id!)
        this.notificationService.message('related-movement-messages.deleted')
      }).catch((e) => this.notificationService.error(e))
    })
  }

  // The group is read again after adding a yield
  private reload = (related: RelatedMovementModel): void => {
    this.relatedMovementsService.getById(related.id!).pipe(
      take(1),
      switchMap((updated) => {
        related.related = updated.related
        return this.getMovements(related)
      })
    ).subscribe({
      next: (movements) => this.setMovements(related, movements),
      error: (e) => this.notificationService.error(e)
    })
  }

  private getMovements = (related: RelatedMovementModel): Observable<MovementModel[]> =>
    this.movementService.getMovementsByRelated(related.related).pipe(map(x => x.map(y => ({ ...y, date: new Date(y.time) }))))

  private setMovements = (related: RelatedMovementModel, movements: MovementModel[]): void => {
    const type = HelperService.getRelatedProgressType(related)
    this.summaries.set(related.id!, HelperService.getRelatedSummary(type, related.totalAmount,
      movements.map(x => ({ amount: x.amount, isExpense: HelperService.isExpense(x.type), date: x.date, direction: x.direction }))))
    const savings = movements.filter(x => HelperService.isSaving(x.type))
    this.missingYields.set(related.id!, related.finishedAt ? undefined : this.moveToSavingService.missingYieldOf(savings, related.name, related.id))
    if (savings.length > 0 && savings.length < movements.length) {
      this.mixed.add(related.id!)
    } else {
      this.mixed.delete(related.id!)
    }
  }

  // Open groups first, the most recent activity first; then the finished ones, the last finished first
  private sortGroups = (): void => {
    const lastDate = (x: RelatedMovementModel) => this.summaries.get(x.id!)?.lastDate?.getTime() ?? 0
    this.relatedMovements.sort((a, b) =>
      Number(!!a.finishedAt) - Number(!!b.finishedAt)
      || (b.finishedAt ?? 0) - (a.finishedAt ?? 0)
      || lastDate(b) - lastDate(a))
  }
}
