import { Injectable } from '@angular/core';
import { BehaviorSubject, map } from 'rxjs';

// The bar under the toolbar for work started by parts of a screen (a row that hides its category, a switch
// that pauses a fixed movement...): they wrap their promise in track() and app-page-layout shows the bar meanwhile
@Injectable({
  providedIn: 'root'
})
export class ProgressService {
  private readonly running = new BehaviorSubject(0)
  public readonly busy$ = this.running.pipe(map(x => x > 0))

  public track = async <T>(work: Promise<T>): Promise<T> => {
    this.running.next(this.running.value + 1)
    try {
      return await work
    } finally {
      this.running.next(this.running.value - 1)
    }
  }
}
