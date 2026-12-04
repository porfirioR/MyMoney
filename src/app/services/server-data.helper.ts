import { DocumentData, fromRef, Query } from '@angular/fire/firestore';
import { Observable, defer, filter, map } from 'rxjs';

// Like collectionData, but it skips the copy of the cache while there is internet, so the screens show what is on the server.
// Without internet it shows what the cache has.
// Saving something gives two snapshots: the change itself and, later, the server confirming it with the same data.
// Only the first one is emitted, so the screen is drawn once.
// fromRef of AngularFire runs inside the Angular zone, so the screens update as soon as the data arrives
export const serverData = <T = DocumentData>(ref: Query<T>, options?: { idField?: string }): Observable<T[]> =>
  defer(() => {
    let emitted = false
    return fromRef(ref, { includeMetadataChanges: true }).pipe(
      filter(snapshot => {
        if (snapshot.metadata.fromCache && navigator.onLine && !emitted) { return false }
        // Nothing changed in the documents, only whether they are confirmed or come from the cache
        if (emitted && snapshot.docChanges().length === 0) { return false }
        emitted = true
        return true
      }),
      map(snapshot => snapshot.docs.map(x => (options?.idField ? { ...x.data(), [options.idField]: x.id } : x.data()) as T))
    )
  })
