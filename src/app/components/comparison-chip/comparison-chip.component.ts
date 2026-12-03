import { Component, Input } from '@angular/core';
import { ComparisonModel } from '../../services/comparison.helper';

// "Bastante más que en nov", "El doble que en 2025": green when it is good news, red when it is bad.
// Nothing when it is about the same or there was nothing before
@Component({
  selector: 'app-comparison-chip',
  templateUrl: './comparison-chip.component.html',
  styleUrls: ['./comparison-chip.component.scss']
})
export class ComparisonChipComponent {
  @Input() comparison?: ComparisonModel
  // Name of the previous period: "nov", "2025"
  @Input() period = ''
  // The period on its own line, centered: under the totals of the header
  @Input() stacked = false
}
