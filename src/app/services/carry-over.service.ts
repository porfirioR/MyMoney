import { Injectable } from '@angular/core';
import { getAggregateFromServer, query, QueryConstraint, sum, where } from '@angular/fire/firestore';
import { firstValueFrom } from 'rxjs';
import { CategoryType } from '../enums/category-type.enum';
import { SavingDirection } from '../enums/saving-direction.enum';
import { MovementService } from './movement.service';
import { UserService } from './user.service';
import { HelperService } from './helper.service';

// From when the balance is carried and with how much it started
export interface CarryOverStart {
  year: number
  month: number
  time: number
  initial: number
}

// What is left each month goes on to the next one: the balance before a month is the initial balance plus
// incomes − expenses − saved of every month since the start. It is always calculated, never stored, so editing an old
// movement fixes the following months by itself.
// The totals are added on the server (aggregation queries): Firestore charges one read for each 1000 movements added,
// instead of one read for each movement
@Injectable({
  providedIn: 'root'
})
export class CarryOverService {

  constructor(
    private readonly movementService: MovementService,
    private readonly userService: UserService
  ) { }

  // undefined while the option is off
  public getStart = (): CarryOverStart | undefined => {
    const config = this.userService.item?.userConfiguration
    if (!config?.carryOver || !config.carryOverStart) { return undefined }
    const [year, month] = config.carryOverStart.split('-').map(Number)
    if (!year || !month) { return undefined }
    return { year, month: month - 1, time: new Date(year, month - 1, 1).getTime(), initial: config.carryOverInitial ?? 0 }
  }

  // The balance on the first day of the month (before its movements); undefined when the option is off or the month
  // is before the start. It fails without internet: the aggregations are only answered by the server
  public getOpeningBalance = async (year: number, month: number): Promise<number | undefined> => {
    const start = this.getStart()
    if (!start) { return undefined }
    const time = new Date(year, month, 1).getTime()
    if (time < start.time) { return undefined }
    if (time === start.time) { return start.initial }
    try {
      const [income, expense, saved] = await Promise.all([
        this.sum(CategoryType.income, start.time, time),
        this.sum(CategoryType.expense, start.time, time),
        this.getSaved(start.time, time)
      ])
      return start.initial + income - expense - saved
    } catch (e) {
      // If the server sums fail, the movements of the range are read and added here (more reads, same result)
      console.warn('carry-over: aggregation failed, reading the movements', e)
      return start.initial + await this.getLeftByReading(start.time, time)
    }
  }

  // incomes − expenses − saved between two times, reading every movement of the range
  private getLeftByReading = async (startTime: number, endTime: number): Promise<number> => {
    const [incomes, expenses, savings] = await Promise.all([
      firstValueFrom(this.movementService.getBetween(CategoryType.income, startTime, endTime - 1)),
      firstValueFrom(this.movementService.getBetween(CategoryType.expense, startTime, endTime - 1)),
      firstValueFrom(this.movementService.getBetween(CategoryType.saving, startTime, endTime - 1))
    ])
    const total = (list: { amount: number }[]) => list.reduce((acc, x) => acc + x.amount, 0)
    return total(incomes) - total(expenses) - HelperService.getSavingTotals(savings).saved
  }

  // Saved = deposits − withdrawals, like the available of each month (yields stay inside the saving).
  // Old deposits may not store their direction, so they are the total minus withdrawals and yields.
  // Withdrawals and yields need the index direction + time (firestore.indexes.json): while it is not built the
  // savings of the range are read one by one (there are few of them)
  private getSaved = async (startTime: number, endTime: number): Promise<number> => {
    try {
      const [total, withdrawn, yields] = await Promise.all([
        this.sum(CategoryType.saving, startTime, endTime),
        this.sum(CategoryType.saving, startTime, endTime, where('direction', '==', SavingDirection.Withdrawal)),
        this.sum(CategoryType.saving, startTime, endTime, where('direction', '==', SavingDirection.Yield))
      ])
      return total - yields - 2 * withdrawn
    } catch (e) {
      console.warn(e)
      const savings = await firstValueFrom(this.movementService.getBetween(CategoryType.saving, startTime, endTime - 1))
      return HelperService.getSavingTotals(savings).saved
    }
  }

  private sum = async (type: CategoryType, startTime: number, endTime: number, ...constraints: QueryConstraint[]): Promise<number> => {
    const ref = query(this.movementService.getReference(type), where('time', '>=', startTime), where('time', '<', endTime), ...constraints)
    const snapshot = await getAggregateFromServer(ref, { total: sum('amount') })
    return snapshot.data().total ?? 0
  }
}
