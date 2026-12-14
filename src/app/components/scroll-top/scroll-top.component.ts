import { Component, HostListener } from '@angular/core';

// "Back to top" for every screen (it lives in app-page-layout): a small round button on the left,
// at the height of the add button, that appears once about half a screen was scrolled
@Component({
  selector: 'app-scroll-top',
  templateUrl: './scroll-top.component.html',
  styleUrls: ['./scroll-top.component.scss']
})
export class ScrollTopComponent {
  protected visible = false

  @HostListener('window:scroll')
  protected onWindowScroll(): void {
    this.visible = window.scrollY > window.innerHeight / 2
  }

  protected scrollToTop = (): void => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}
