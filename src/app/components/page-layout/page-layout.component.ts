import { Component, EventEmitter, HostBinding, Input, Output, ViewChild } from '@angular/core';
import { MatSidenav } from '@angular/material/sidenav';
import { ProgressService } from '../../services/progress.service';

// Shared toolbar for every screen: side menu screens show the menu button, inner screens show a back button.
// Toolbar buttons are projected with the toolbarActions attribute.
@Component({
  selector: 'app-page-layout',
  templateUrl: './page-layout.component.html',
  styleUrls: ['./page-layout.component.scss']
})
export class PageLayoutComponent {
  @Input() title = ''
  @Input() backButton = false
  @Input() year?: number
  // The screen is loading or saving something: the bar under the toolbar moves
  @Input() loading = false
  @Output() back = new EventEmitter<void>()
  // title="..." also stays as an attribute of the element, and the browser showed it as a tooltip over the whole screen
  @HostBinding('attr.title') protected readonly hostTitle = null
  @ViewChild(MatSidenav) private sidenav?: MatSidenav

  constructor(protected readonly progressService: ProgressService) { }

  protected toggleMenu = (): void => {
    this.sidenav?.toggle()
  }
}
