import { Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { MatLegacyCheckbox as MatCheckbox } from '@angular/material/legacy-checkbox';

// "Marcar todos / Desmarcar todos" over a list with checkboxes: the same look and texts in every list.
// The list decides what "all" is (for example, only the ones its search shows)
@Component({
  selector: 'app-check-all',
  templateUrl: './check-all.component.html',
  styleUrls: ['./check-all.component.scss']
})
export class CheckAllComponent {
  // Every one is checked
  @Input() checked = false
  // Some are checked and others are not: the box shows a line
  @Input() indeterminate = false
  @Input() disabled = false
  // How many are checked, shown next to the text when given
  @Input() count?: number
  // true: check all of them; false: uncheck all of them (when every one or only some are checked)
  @Output() toggle = new EventEmitter<boolean>()
  @ViewChild('box') private box?: MatCheckbox

  protected onChange = (): void => {
    this.toggle.emit(!(this.checked || this.indeterminate))
    // The box changed by itself on the click; once the list updated, it shows what the list says
    setTimeout(() => {
      if (!this.box) { return }
      this.box.checked = this.checked
      this.box.indeterminate = this.indeterminate
    })
  }
}
