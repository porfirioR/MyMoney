import { Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { CategoryModel } from '../models/category.model';
import { UserCategoryModel } from '../models/user-category.model';
import { UserCategoryService } from './user-category.service';
import { HelperService } from './helper.service';
import { MovementModel } from '../models/movement.model';
import { MovementService } from './movement.service';
import { MoveToSavingService } from './move-to-saving.service';
import { RecurringMovementService } from './recurring-movement.service';
import { SearchHelper } from './search.helper';
import { UserService } from './user.service';

// An own category whose movements go to another category of the same type ("Super (mía)" → "Supermercado")
export interface MergeCategoryPlanModel {
  category: CategoryModel
  target: CategoryModel
  // Only these movements (by id); without it, all of them
  movementIds?: Set<string>
}

// Joins own categories repeated with the system ones: the movements keep their id, date, amount and type,
// so the groups still find them; only the category changes
@Injectable({
  providedIn: 'root'
})
export class MergeCategoriesService {
  // A batch accepts 500 operations
  private static readonly movementsPerBatch = 450

  constructor(
    private readonly movementService: MovementService,
    private readonly moveToSavingService: MoveToSavingService,
    private readonly recurringMovementService: RecurringMovementService,
    private readonly userService: UserService,
    private readonly translateService: TranslateService,
    private readonly userCategoryService: UserCategoryService
  ) { }

  // Types are stored as "Expense" or "expense" depending on when the category was created
  private sameType = (category: CategoryModel, type: string): boolean => category.type.toLowerCase() === type.toLowerCase()

  // Own categories of the type, also the hidden ones: the system ones are shared by every user
  public getOwnCategories = (type: string): CategoryModel[] =>
    this.userService.getAllCategories().filter(x => this.sameType(x, type) && this.moveToSavingService.isOwn(x))

  // Where the movements can go: the active categories of the same type
  public getTargets = (category: CategoryModel): CategoryModel[] =>
    this.userService.getAllCategories().filter(x => this.sameType(x, category.type) && x.active && x.id !== category.id)

  public getMovementsOf = (category: CategoryModel): Promise<MovementModel[]> => this.moveToSavingService.getMovementsOf(category)

  // The one with the most similar name ("Super (mía)" → "Supermercado", "Subscripción" → "Suscripciones"),
  // a system one when both are as similar
  public suggestTarget = (category: CategoryModel, targets: CategoryModel[]): CategoryModel | undefined => {
    const name = this.compact(category.name)
    let best: CategoryModel | undefined
    let bestScore = 0
    targets.forEach(target => {
      const score = this.similarity(name, this.compact(target.name)) + (this.moveToSavingService.isOwn(target) ? 0 : 0.01)
      if (score > bestScore) {
        bestScore = score
        best = target
      }
    })
    return bestScore >= 0.5 ? best : undefined
  }

  // Groups do not change: the movements keep their id and type
  public merge = async (plans: MergeCategoryPlanModel[]): Promise<number> => {
    let moved = 0
    const recurring = await firstValueFrom(this.recurringMovementService.getAll())
    for (const plan of plans) {
      const all = await this.getMovementsOf(plan.category)
      const movements = plan.movementIds ? all.filter(x => plan.movementIds!.has(x.id!)) : all
      if (movements.length === 0) { continue }
      const whole = movements.length === all.length
      // An own category moved whole into a system one: the target takes its colors and place, so nothing looks different
      if (whole && this.moveToSavingService.isOwn(plan.category) && !this.moveToSavingService.isOwn(plan.target)) {
        await this.copyColors(plan.category, plan.target)
      }
      const changes = {
        categoryId: plan.target.id,
        icon: plan.target.icon,
        color: plan.target.color,
        backgroundColor: plan.target.backgroundColor
      }
      for (let i = 0; i < movements.length; i += MergeCategoriesService.movementsPerBatch) {
        const batch = this.movementService.openBatch()
        movements.slice(i, i + MergeCategoriesService.movementsPerBatch).forEach(movement =>
          batch.update(this.movementService.getMovementDocumentReferenceById(plan.category.type, movement.id!), changes))
        await batch.commit()
      }
      moved += movements.length
      // The fixed movements of the category are reminded with the new one, once the whole category moved
      if (!whole) { continue }
      for (const item of recurring.filter(x => x.categoryId === plan.category.id)) {
        await this.recurringMovementService.save({ ...item, categoryId: plan.target.id, icon: plan.target.icon })
      }
    }
    return moved
  }

  // Colors and position are saved in the data of the user (user_categories): the target takes the place of the
  // deleted one in the list, so the order is not lost; the budget too when the target had none
  private copyColors = async (source: CategoryModel, target: CategoryModel): Promise<void> => {
    const userCategory = this.userService.getUserCategories().find(x => x.categoryId === target.id)
    const request = new UserCategoryModel(
      target.active,
      target.id,
      this.userService.getUserEmail(),
      userCategory?.id,
      undefined,
      source.color ?? target.color,
      source.backgroundColor ?? target.backgroundColor,
      source.order ?? userCategory?.order ?? target.order ?? 0,
      target.budget ?? source.budget ?? null
    )
    const reference = await this.userCategoryService.upsertCategory(request)
    if (reference) {
      request.id = reference.id
    }
    this.userService.setUserCategory(request)
    target.color = request.color
    target.backgroundColor = request.backgroundColor
    target.budget = request.budget ?? null
    target.order = request.order
  }

  // Only the ones left empty; returns the names of the ones kept
  public deleteCategories = (categories: CategoryModel[]): Promise<string[]> => this.moveToSavingService.deleteCategories(categories)

  // "Super (mía)" → "super": without accents, parentheses, spaces or symbols, in the language of the user
  private compact = (name: string): string => SearchHelper.normalize(this.translateService.instant(name))
    .replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '')

  // One name inside the other counts as the same; otherwise the shared pairs of letters (Dice coefficient)
  private similarity = (a: string, b: string): number => {
    if (a.length < 3 || b.length < 3) { return a === b ? 1 : 0 }
    if (a.includes(b) || b.includes(a)) { return 0.9 }
    const pairs = (text: string): string[] => [...text].slice(1).map((x, i) => text[i] + x)
    const left = pairs(a)
    const right = pairs(b)
    let shared = 0
    left.forEach(pair => {
      const index = right.indexOf(pair)
      if (index >= 0) {
        shared++
        right.splice(index, 1)
      }
    })
    return (2 * shared) / (left.length + pairs(b).length)
  }
}
