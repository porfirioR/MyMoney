import { Injectable } from '@angular/core';
import { arrayRemove, arrayUnion, collection, CollectionReference, deleteDoc, deleteField, doc, DocumentReference, Firestore, getDoc, Query, query, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { serverData } from './server-data.helper';
import { CategoryType } from '../enums/category-type.enum';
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

  // A month is reminded from these days before its date, so it does not show the whole month before it is paid
  public static readonly remindDaysBefore = 5

  // The first month reminded is the one after the movement that creates it (that movement already counts as loaded).
  // Marking an old movement reaches back to the previous month at most, so months already registered by hand
  // are not filled with reminders
  public static startFrom = (time: number): number => {
    const now = new Date()
    return Math.max(time, new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime())
  }

  // Past months always; the current one from a few days before its date; future months never
  public static isDue = (recurring: RecurringMovementModel, year: number, month: number, now = new Date()): boolean => {
    const remindFrom = new Date(RecurringMovementService.getTime(recurring, year, month))
    remindFrom.setDate(remindFrom.getDate() - RecurringMovementService.remindDaysBefore)
    return remindFrom.getTime() <= now.getTime()
  }

  public getAll = (): Observable<RecurringMovementModel[]> =>
    serverData<RecurringMovementModel>(this.getReference() as Query<RecurringMovementModel>, { idField: 'id' }).pipe(take(1))

  // A new reference, so the movement that creates it can point to it before saving both
  public newReference = (): DocumentReference => doc(this.getReference())

  public save = (recurring: RecurringMovementModel, reference?: DocumentReference): Promise<void> => {
    const { id, ...data } = recurring
    return setDoc(reference ?? doc(this.getReference(), id), this.clean(data))
  }

  // The movements it loaded stay, but they stop pointing to it: otherwise they still look fixed when edited
  public delete = async (id: string): Promise<void> => {
    const email = this.userService.getUserEmail()
    const types = [CategoryType.expense, CategoryType.income, CategoryType.saving]
    const linked = await Promise.all(types.map(type => {
      const reference = collection(this.firestore, `${CollectionType.Movements}/${email}/${type.toLowerCase()}`)
      return firstValueFrom(serverData(query(reference, where('recurringId', '==', id)), { idField: 'id' }).pipe(take(1)))
        .then(movements => movements.map(x => doc(reference, x['id'])))
    }))
    const references = linked.flat()
    for (let i = 0; i < references.length; i += 450) {
      const batch = writeBatch(this.firestore)
      references.slice(i, i + 450).forEach(x => batch.update(x, { recurringId: deleteField() }))
      await batch.commit()
    }
    await deleteDoc(doc(this.getReference(), id))
  }

  public exists = async (id: string): Promise<boolean> =>
    (await getDoc(doc(this.getReference(), id))).exists()

  // Undefined when it was deleted
  public get = async (id: string): Promise<RecurringMovementModel | undefined> => {
    const snapshot = await getDoc(doc(this.getReference(), id))
    return snapshot.exists() ? { ...(snapshot.data() as RecurringMovementModel), id: snapshot.id } : undefined
  }

  public skipMonth = (id: string, key: string): Promise<void> =>
    updateDoc(doc(this.getReference(), id), { skippedMonths: arrayUnion(key) })

  public unskipMonth = (id: string, key: string): Promise<void> =>
    updateDoc(doc(this.getReference(), id), { skippedMonths: arrayRemove(key) })

  // The ones of the month still to load: active, created that month or before, already due (or about to be),
  // not skipped and not loaded yet. Each one is dated in the month being viewed
  public getPending = (recurring: RecurringMovementModel[], movements: MovementModel[], year: number, month: number): RecurringMovementModel[] => {
    const key = RecurringMovementService.monthKey(year, month)
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59).getTime()
    const loaded = new Set(movements.map(x => x.recurringId).filter(Boolean))
    return recurring
      .filter(x => x.active && x.createdAt <= monthEnd && !x.skippedMonths?.includes(key) && !loaded.has(x.id)
        && RecurringMovementService.isDue(x, year, month))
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
