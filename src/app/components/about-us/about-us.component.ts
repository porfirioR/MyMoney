import { Component } from '@angular/core';
import { APP_NAME } from '../../constants/app.constants';
import { NotificationService } from '../../services/notification.service';

@Component({
  selector: 'app-about-us',
  templateUrl: './about-us.component.html',
  styleUrls: ['./about-us.component.scss']
})
export class AboutUsComponent {
  protected title = APP_NAME
  // The public address of the app; the QR (assets/img/share-qr.svg) points to the same one.
  // The QR is a static file: if the address changes, it has to be generated again
  protected readonly appUrl = 'https://mymoney-993366.web.app'

  constructor(private readonly notificationService: NotificationService) { }

  protected copyUrl = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(this.appUrl)
      this.notificationService.message('about-messages.copied')
    } catch {
      // Without clipboard access (old browser or not allowed) the address can still be selected by hand
      this.notificationService.message('about-messages.copy-error')
    }
  }
}
