import { Component, EventEmitter, Input, Output } from '@angular/core';

// "Marcar todos / Desmarcar todos" over a list with checkboxes: the same look and texts in every list.
// The list decides what "all" is (for example, only the ones its search shows)
@Component({
  selector: 'app-check-all',
  templateUrl: './check-all.component.html',
  styleUrls: ['./check-all.component.scss']
})
export class CheckAllComponent {
  // Every one is checked: the option unchecks them
  @Input() checked = false
  // Some are checked and others are not: the box shows a line
  @Input() indeterminate = false
  @Input() disabled = false
  // How many are checked, shown next to the text when given
  @Input() count?: number
  @Output() toggle = new EventEmitter<void>()
}
