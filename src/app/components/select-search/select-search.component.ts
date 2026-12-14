import { Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';

// Search box at the top of a mat-select panel (put it as the first child of the mat-select).
// The select's own "type a letter" search reads the whole text of each option, and in the category
// options that includes the icon name in English ("phone_in_talk Teléfono"): this one filters by the
// name the user sees. Call focus() when the panel opens and clear the text when it closes
@Component({
  selector: 'app-select-search',
  templateUrl: './select-search.component.html',
  styleUrls: ['./select-search.component.scss']
})
export class SelectSearchComponent {
  @Input() value = ''
  @Input() placeholder = 'search-messages.categories-label'
  // No option matches: the panel says so instead of looking empty
  @Input() empty = false
  @Output() valueChange = new EventEmitter<string>()
  @ViewChild('input') private input?: ElementRef<HTMLInputElement>

  // Keys that still belong to the select: move through the options, choose one, close
  private static readonly selectKeys = ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab']

  public focus = (): void => {
    setTimeout(() => this.input?.nativeElement.focus())
  }

  protected onKeydown = (event: KeyboardEvent): void => {
    if (!SelectSearchComponent.selectKeys.includes(event.key)) {
      // Letters and spaces are text here: the select would jump to an option or choose it
      event.stopPropagation()
    }
  }

  protected clear = (): void => {
    this.valueChange.emit('')
    this.focus()
  }
}
