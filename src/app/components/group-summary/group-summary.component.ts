import { Component, Input } from '@angular/core';
import { RelatedProgressType } from '../../enums/related-progress-type.enum';
import { RelatedMovementSummaryModel } from '../../models/related-movement-summary.model';

// "Tenés guardado 2.307.000", "Pagaste 1.200.000 de 1.800.000 · Te falta pagar 600.000".
// Used by the list of groups and by the screen of a group
@Component({
  selector: 'app-group-summary',
  templateUrl: './group-summary.component.html',
  styleUrls: ['./group-summary.component.scss']
})
export class GroupSummaryComponent {
  @Input() summary!: RelatedMovementSummaryModel
  @Input() numberType = 'en-US'
  // The line with every total (deposited, withdrawn, earned / came in, went out)
  @Input() details = false

  protected get type(): RelatedProgressType {
    return this.summary.progressType
  }

  // Savings show what is in the saving today; the others what was paid, collected or the result
  protected get main(): number {
    switch (this.type) {
      case RelatedProgressType.Saving: return this.summary.savingBalance
      case RelatedProgressType.Income: return this.summary.incomeAmount
      case RelatedProgressType.Balance: return this.summary.balance
      default: return this.summary.expenseAmount
    }
  }

  // With a goal, the progress line already says what was paid or collected; a saving only adds what is in it, when there is something
  protected get showHeadline(): boolean {
    if (this.summary.goal <= 0) { return true }
    return this.type === RelatedProgressType.Saving && this.main !== 0
  }

  protected get progress(): number {
    return Math.max(this.summary.progress, 0)
  }

  protected get remaining(): number {
    return this.summary.remaining
  }

  protected get percent(): number {
    return Math.min(this.summary.percent, 100)
  }

  protected abs = (value: number): number => Math.abs(value)
}
