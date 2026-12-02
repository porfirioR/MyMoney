import { Injectable } from '@angular/core';
import { arrayRemove, arrayUnion, collection, collectionData, CollectionReference, deleteDoc, doc, DocumentReference, Firestore, Query, setDoc, updateDoc, writeBatch } from '@angular/fire/firestore';
import { firstValueFrom, Observable, take } from 'rxjs';
import { CollectionType } from '../enums/collection-type.enum';
import { MovementModel } from '../models/movement.model';
import { RecurringMovementModel, RecurringToLoadModel } from '../models/recurring-movement.model';
import { HelperService } from './helper.service';
import { RelatedMovementService } from './related-movement.service';
import { UserService } from './user.service';

// Firestore accepts up to 500 writes per batch; each movement may also update a few groups
const MOVEMENTS_PER_BATCH = 100

@Injectable({
  providedIn: 'root'
})
export class RecurringMovementService {
  constructor(
    private readonly firestore: Firestore,
    private readonly userService: UserService,
    private readonly relatedMovementService: RelatedMovementService
  ) { }

  // 'YYYY-MM' of a month (0 = January)
  public static monthKey = (year: number, month: number): string => `${year}-${String(month + 1).padStart(2, '0')}`

  // The day of the month, or the last day when the month is shorter (31 in February → 28 or 29)
  public static getTime = (recurring: RecurringMovementModel, year: number, month: number): number => {
    const lastDay = new Date(year, month + 1, 0).getDate()
    return new Date(year, month, Math.min(recurring.day, lastDay)).getTime()
  }

  // The first month reminded: the month of the movement that creates it, or this month when that movement
  // is older (marking an old movement does not fill the months in between with reminders)
  public static startFrom = (time: number): number => {
    const now = new Date()
    return Math.max(time, new Date(now.getFullYear(), now.getMonth(), 1).getTime())
  }

  public getAll = (): Observable<RecurringMovementModel[]> =>
    collectionData<RecurringMovementModel>(this.getReference() as Query<RecurringMovementModel>, { idField: 'id' }).pipe(take(1))

  // A new reference, so the movement that creates it can point to it before saving both
  public newReference = (): DocumentReference => doc(this.getReference())

  public save = (recurring: RecurringMovementModel, reference?: DocumentReference): Promise<void> => {
    const { id, ...data } = recurring
    return setDoc(reference ?? doc(this.getReference(), id), this.clean(data))
  }

  public delete = (id: string): Promise<void> => deleteDoc(doc(this.getReference(), id))

  public skipMonth = (id: string, key: string): Promise<void> =>
    updateDoc(doc(this.getReference(), id), { skippedMonths: arrayUnion(key) })

  public unskipMonth = (id: string, key: string): Promise<void> =>
    updateDoc(doc(this.getReference(), id), { skippedMonths: arrayRemove(key) })

  // The ones of the month still to load: active, created that month or before, not skipped and not loaded yet
  public getPending = (recurring: RecurringMovementModel[], movements: MovementModel[], year: number, month: number): RecurringMovementModel[] => {
    const key = RecurringMovementService.monthKey(year, month)
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59).getTime()
    const loaded = new Set(movements.map(x => x.recurringId).filter(Boolean))
    return recurring
      .filter(x => x.active && x.createdAt <= monthEnd && !x.skippedMonths?.includes(key) && !loaded.has(x.id))
      .sort((a, b) => a.day - b.day)
  }

  // Creates the movements of the month with the chosen amounts and adds each one to its groups
  public load = async (rows: RecurringToLoadModel[], year: number, month: number): Promise<number> => {
    const selected = rows.filter(x => x.selected && x.amount > 0)
    if (selected.length === 0) { return 0 }
    const email = this.userService.getUserEmail()
    const categories = this.userService.getAllCategories()
    // Groups deleted since the fixed movement was created are left out
    const groupIds = new Set((await firstValueFrom(this.relatedMovementService.getAll().pipe(take(1)))).map(x => x.id))
    for (let i = 0; i < selected.length; i += MOVEMENTS_PER_BATCH) {
      const batch = writeBatch(this.firestore)
      selected.slice(i, i + MOVEMENTS_PER_BATCH).forEach(({ recurring, amount }) => {
        const category = categories.find(x => x.id === recurring.categoryId)
        const movement: MovementModel = {
          type: recurring.type,
          categoryId: recurring.categoryId,
          icon: category?.icon ?? recurring.icon,
          color: category?.color,
          backgroundColor: category?.backgroundColor,
          memorandum: recurring.memorandum ?? '',
          amount,
          time: RecurringMovementService.getTime(recurring, year, month),
          recurringId: recurring.id
        }
        if (HelperService.isSaving(recurring.type) && recurring.direction) {
          movement.direction = recurring.direction
        }
        const reference = doc(collection(this.firestore, `${CollectionType.Movements}/${email}/${recurring.type.toLowerCase()}`))
        batch.set(reference, this.clean(movement))
        recurring.relatedIds?.filter(x => groupIds.has(x)).forEach(groupId => batch.update(
          this.relatedMovementService.getReferenceById(groupId),
          { related: arrayUnion({ id: reference.id, type: recurring.type }) }
        ))
      })
      await batch.commit()
    }
    return selected.length
  }

  private getReference = (): CollectionReference =>
    collection(this.firestore, `${CollectionType.Movements}/${this.userService.getUserEmail()}/recurring`)

  // Firestore rejects undefined fields
  private clean = <T extends object>(data: T): T =>
    Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) as T
}
