import { DocumentData, onSnapshot, Query } from '@angular/fire/firestore';
import { Observable } from 'rxjs';

// Like collectionData, but with the cache of the browser on (app.module) it skips the copy saved in the cache
// while there is internet: the screens keep showing what is on the server, as before the cache.
// The cache still saves reads: a query asked again within 30 minutes is only charged for what changed.
// Without internet it shows what the cache has.
// Saving something gives two snapshots: the change itself and, later, the server confirming it with the same data.
// Only the first one is emitted, so the screen is drawn once
export const serverData = <T = DocumentData>(ref: Query<T>, options?: { idField?: string }): Observable<T[]> =>
  new Observable<T[]>(subscriber => {
    let emitted = false
    return onSnapshot(ref, { includeMetadataChanges: true }, {
      next: snapshot => {
        if (snapshot.metadata.fromCache && navigator.onLine && !emitted) { return }
        // Nothing changed in the documents, only whether they are confirmed or come from the cache
        if (emitted && snapshot.docChanges().length === 0) { return }
        emitted = true
        subscriber.next(snapshot.docs.map(x => (options?.idField ? { ...x.data(), [options.idField]: x.id } : x.data()) as T))
      },
      error: e => subscriber.error(e)
    })
  })
