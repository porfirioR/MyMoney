import { Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, take } from 'rxjs';
import { deleteDoc, getCountFromServer, getDocs, limit, query, where } from '@angular/fire/firestore';
import { ResourceType } from '../enums/resource-type.enum';
import { CategoryService } from './category.service';
import { CategoryType } from '../enums/category-type.enum';
import { RelatedProgressType } from '../enums/related-progress-type.enum';
import { SavingDirection } from '../enums/saving-direction.enum';
import { CategoryModel } from '../models/category.model';
import { ConfigurationModel } from '../models/configuration.model';
import { MissingYieldModel, MoveToSavingPlanModel, MoveToSavingResultModel } from '../models/move-to-saving.model';
import { MovementModel } from '../models/movement.model';
import { RelatedMovementModel } from '../models/related-movement.model';
import { UserCategoryModel } from '../models/user-category.model';
import { DEFAULT_BACKGROUND_COLOR, DEFAULT_ICON_COLOR } from '../constants/category.constants';
import { ConfigurationService } from './configuration.service';
import { HelperService } from './helper.service';
import { MovementService } from './movement.service';
import { RelatedMovementService } from './related-movement.service';
import { UserCategoryService } from './user-category.service';
import { UserService } from './user.service';
import { RecurringMovementService } from './recurring-movement.service';

// Moves the movements of expense or income categories used as savings ("Ahorro", "Inversiones"...)
// to a saving category, keeping their ids so the related groups still find them
@Injectable({
  providedIn: 'root'
})
export class MoveToSavingService {
  // Names (translated or not, without accents) that suggest a category was used as a saving
  private static readonly savingWords = ['ahorro', 'saving', 'inversion', 'invest', 'cda', 'plazo fijo', 'fixed-term', 'fondo mutuo', 'mutual fund', 'interes', 'interest', 'rendimiento', 'yield']
  private static readonly yieldWords = ['interes', 'interest', 'rendimiento', 'yield']
  // Ids of the system saving categories (scripts/seed-saving-categories.mjs) and the words that point to each one
  private static readonly targetWords: [string, string[]][] = [
    // The more specific words first: "fondo de emergencia" is not a mutual fund
    ['system-saving-emergency', ['emergencia', 'emergency']],
    ['system-saving-retirement', ['jubil', 'retir', 'pension']],
    ['system-saving-foreign-currency', ['dolar', 'dollar', 'usd', 'divisa', 'currency']],
    ['system-saving-crypto', ['cripto', 'crypto', 'bitcoin', 'usdt']],
    ['system-saving-home', ['casa', 'home']],
    ['system-saving-cda', ['cda']],
    ['system-saving-fixed-term', ['plazo', 'fixed']],
    ['system-saving-mutual-fund', ['fondo', 'fund']],
    ['system-saving-scheduled', ['programado', 'scheduled']],
    ['system-saving-rotating', ['rueda', 'rotating']],
    ['system-saving-stocks-bonds', ['accion', 'bono', 'stock', 'bond', 'inversion', 'invest']]
  ]
  private static readonly defaultTargetId = 'system-saving-free'
  // Each movement is two operations (create in saving, delete the old one) and a batch accepts 500
  private static readonly movementsPerBatch = 250
  private static readonly groupsPerBatch = 450
  // Checked once per session: the main screen is opened many times
  private notice?: Promise<boolean>

  constructor(
    private readonly movementService: MovementService,
    private readonly relatedMovementService: RelatedMovementService,
    private readonly userService: UserService,
    private readonly userCategoryService: UserCategoryService,
    private readonly configurationService: ConfigurationService,
    private readonly categoryService: CategoryService,
    private readonly translateService: TranslateService,
    private readonly recurringMovementService: RecurringMovementService
  ) { }

  // The system income "Interest" is paid by others (a loan you gave): it is a real income, not a saving
  private static readonly notSavingIds = ['system-income-interest']

  public isSavingLike = (category: CategoryModel): boolean =>
    !MoveToSavingService.notSavingIds.includes(category.id) && this.hasWord(category, MoveToSavingService.savingWords)

  // Every expense and income category (also hidden ones), the ones that look like savings first
  public getCandidates = (): CategoryModel[] => {
    const candidates = this.userService.getAllCategories().filter(x => !HelperService.isSaving(x.type))
    const name = (x: CategoryModel) => this.translateService.instant(x.name) as string
    return candidates.sort((a, b) => Number(this.isSavingLike(b)) - Number(this.isSavingLike(a)) || name(a).localeCompare(name(b)))
  }

  public getSavingCategories = (): CategoryModel[] =>
    this.userService.getAllCategories().filter(x => HelperService.isSaving(x.type) && x.active)

  public suggestTarget = (category: CategoryModel, savingCategories: CategoryModel[]): CategoryModel | undefined => {
    const match = MoveToSavingService.targetWords.find(([, words]) => this.hasWord(category, words))
    const targetId = match?.[0] ?? MoveToSavingService.defaultTargetId
    return savingCategories.find(x => x.id === targetId)
      ?? savingCategories.find(x => x.id === MoveToSavingService.defaultTargetId)
      ?? savingCategories[0]
  }

  // Expenses were money put in the saving; incomes, money taken out (or interest it earned)
  public suggestDirection = (category: CategoryModel, target?: CategoryModel): SavingDirection => {
    if (HelperService.isExpense(category.type)) {
      return SavingDirection.Deposit
    }
    return target?.earnsInterest && this.hasWord(category, MoveToSavingService.yieldWords) ? SavingDirection.Yield : SavingDirection.Withdrawal
  }

  public getMovementsOf = (category: CategoryModel): Promise<MovementModel[]> => this.getMovements(category)

  // How many movements a category has, without reading them (a count costs about one read)
  public countMovements = async (category: CategoryModel): Promise<number> => {
    const reference = query(this.movementService.getReference(category.type), where('categoryId', '==', category.id))
    return (await getCountFromServer(reference)).data().count
  }

  // Only reads whether there is at least one movement (one document), not all of them
  public hasMovements = async (category: CategoryModel): Promise<boolean> => {
    const reference = query(this.movementService.getReference(category.type), where('categoryId', '==', category.id), limit(1))
    return !(await getDocs(reference)).empty
  }

  // In the main screen only when an active category that looks like a saving still has movements to move
  // (an empty "Ahorro" has nothing to review) and there is where to move them
  public shouldShowNotice = (): Promise<boolean> => {
    const configuration = this.userService.item?.userConfiguration
    if (configuration?.moveToSavingDismissed || this.getSavingCategories().length === 0) {
      return Promise.resolve(false)
    }
    this.notice = this.notice ?? (async () => {
      const candidates = this.userService.getActiveCategories().filter(x => !HelperService.isSaving(x.type) && this.isSavingLike(x))
      for (const category of candidates) {
        if (await this.hasMovements(category)) { return true }
      }
      return false
    })().catch(() => {
      // Without the notice the screen still works; it is checked again next time
      this.notice = undefined
      return false
    })
    return this.notice
  }

  public isNoticeDismissed = (): boolean => !!this.userService.item?.userConfiguration?.moveToSavingDismissed

  public dismissNotice = (): Promise<void> => this.setNoticeDismissed(true)

  // The notice shows again in the main screen, only when there is something to move: it says whether there is now,
  // so the screen can tell that nothing is left (otherwise it looks like the notice is broken)
  public restoreNotice = async (): Promise<boolean> => {
    await this.setNoticeDismissed(false)
    return this.shouldShowNotice()
  }

  private setNoticeDismissed = async (dismissed: boolean): Promise<void> => {
    const current = this.userService.item!.userConfiguration
    // Firestore does not accept undefined fields
    const configuration = Object.fromEntries(
      Object.entries({ ...current, moveToSavingDismissed: dismissed }).filter(([, value]) => value !== undefined)
    ) as unknown as ConfigurationModel
    this.notice = undefined
    const reference = await this.configurationService.upsert(configuration)
    configuration.id = configuration.id ?? reference?.id
    this.userService.setConfiguration(configuration)
  }

  // The groups are updated before the movements: if something fails, running it again finds the same
  // movements in the old category and repeats both steps without duplicating anything
  public migrate = async (plans: MoveToSavingPlanModel[]): Promise<MoveToSavingResultModel> => {
    const result = new MoveToSavingResultModel()
    this.notice = undefined
    for (const plan of plans) {
      const all = await this.getMovements(plan.category)
      const movements = plan.movementIds ? all.filter(x => plan.movementIds!.has(x.id!)) : all
      // Fixed movements of the category are reminded as savings from now on, once the whole category is moved
      if (movements.length === all.length) {
        await this.moveRecurring(plan)
      }
      if (movements.length === 0) { continue }
      await this.updateGroups(movements.map(x => x.id!), result)
      await this.moveMovements(movements, plan)
      result.movements += movements.length
    }
    return result
  }

  // Groups and saving categories of these movements that ended below zero. A group is checked first;
  // a category only when none of its groups already told it
  public findMissingYields = async (movementIds: Set<string>): Promise<MissingYieldModel[]> => {
    if (movementIds.size === 0) { return [] }
    const [savings, groups] = await Promise.all([
      firstValueFrom(this.movementService.getSavingsUntil()),
      firstValueFrom(this.relatedMovementService.getAll().pipe(take(1)))
    ])
    const byId = new Map(savings.map(x => [x.id!, x]))
    const missing: MissingYieldModel[] = []
    const told = new Set<string>()
    groups.filter(x => !x.finishedAt && x.related.some(y => movementIds.has(y.id))).forEach(group => {
      const movements = group.related.map(x => byId.get(x.id)).filter((x): x is MovementModel => !!x)
      const item = this.missingYieldOf(movements, group.name, group.id)
      if (item) {
        missing.push(item)
        told.add(item.categoryId)
      }
    })
    const categoryIds = new Set(savings.filter(x => movementIds.has(x.id!)).map(x => x.categoryId))
    categoryIds.forEach(categoryId => {
      if (told.has(categoryId)) { return }
      const category = this.userService.getAllCategories().find(x => x.id === categoryId)
      const item = this.missingYieldOf(savings.filter(x => x.categoryId === categoryId), this.translateService.instant(category?.name ?? ''))
      if (item) {
        missing.push(item)
      }
    })
    return missing
  }

  // The balance of these saving movements, and what is missing when it is below zero
  public missingYieldOf = (movements: MovementModel[], name: string, groupId?: string): MissingYieldModel | undefined => {
    const balance = movements.reduce((total, x) => total + HelperService.getSavingEffect(x), 0)
    const withdrawals = movements.filter(x => x.direction === SavingDirection.Withdrawal).sort((a, b) => b.time - a.time)
    if (balance >= 0 || withdrawals.length === 0) { return undefined }
    const last = withdrawals[0]
    return { name, categoryId: last.categoryId, amount: Math.round(-balance), time: last.time, memorandum: last.memorandum ?? name, groupId }
  }

  // A yield of the same day as the withdrawal, in its group too
  public addMissingYield = async (item: MissingYieldModel): Promise<void> => {
    const category = this.userService.getAllCategories().find(x => x.id === item.categoryId)
    const movement: MovementModel = {
      type: CategoryType.saving,
      categoryId: item.categoryId,
      icon: category?.icon ?? ('savings' as MovementModel['icon']),
      color: category?.color ?? DEFAULT_ICON_COLOR,
      backgroundColor: category?.backgroundColor ?? DEFAULT_BACKGROUND_COLOR,
      memorandum: item.memorandum,
      amount: item.amount,
      time: item.time,
      direction: SavingDirection.Yield
    }
    const reference = await this.movementService.create(movement)
    if (!item.groupId) { return }
    const group = await firstValueFrom(this.relatedMovementService.getById(item.groupId).pipe(take(1)))
    await this.relatedMovementService.updateRelated(item.groupId, [...group.related, { id: reference.id, type: CategoryType.saving }])
  }

  // Hiding keeps the old categories (and their colors and order); they only stop being offered
  public hideCategories = (categories: CategoryModel[]): Promise<void> => this.setCategoriesActive(categories, false)

  // Hides or shows again, keeping the color, order and budget of each one
  public setCategoriesActive = async (categories: CategoryModel[], active: boolean): Promise<void> => {
    for (const category of categories) {
      const userCategory = this.userService.getUserCategories().find(x => x.categoryId === category.id)
      const request = new UserCategoryModel(
        active,
        category.id,
        this.userService.getUserEmail(),
        userCategory?.id,
        undefined,
        userCategory?.color ?? category.color ?? DEFAULT_ICON_COLOR,
        userCategory?.backgroundColor ?? category.backgroundColor ?? DEFAULT_BACKGROUND_COLOR,
        userCategory?.order ?? category.order ?? 0,
        userCategory?.budget ?? category.budget ?? null
      )
      const reference = await this.userCategoryService.upsertCategory(request)
      if (reference) {
        request.id = reference.id
      }
      this.userService.setUserCategory(request)
      this.userService.setCategoryActive(category.id, active)
    }
  }

  public isOwn = (category: CategoryModel): boolean => category.owner !== ResourceType.ownerSystem

  // Only own categories that were left empty: one that still has movements is kept.
  // The count is asked to the server: right after moving, a reading of the movements may still have the old ones.
  // Returns the names of the ones that were kept
  public deleteCategories = async (categories: CategoryModel[]): Promise<string[]> => {
    const kept: string[] = []
    for (const category of categories.filter(this.isOwn)) {
      if (!(await this.deleteCategory(category))) {
        kept.push(category.name)
      }
    }
    return kept
  }

  // False when it still has movements (then it is not deleted)
  public deleteCategory = async (category: CategoryModel): Promise<boolean> => {
    if (!this.isOwn(category) || (await this.countMovements(category)) > 0) {
      return false
    }
    const userCategory = this.userService.getUserCategories().find(x => x.categoryId === category.id)
    if (userCategory?.id) {
      await deleteDoc(this.userCategoryService.getUserCategoryReferenceById(userCategory.id))
    }
    await this.categoryService.delete(category.id)
    this.userService.removeCategory(category.id)
    return true
  }

  private getMovements = (category: CategoryModel): Promise<MovementModel[]> =>
    firstValueFrom(this.movementService.getMovementsByCategoryId(category.type, category.id).pipe(take(1)))

  // Groups with only moved movements become saving groups (same name and goal); the others keep the links
  private updateGroups = async (movementIds: string[], result: MoveToSavingResultModel): Promise<void> => {
    const moved = new Set(movementIds)
    const groups = await firstValueFrom(this.relatedMovementService.getAll().pipe(take(1)))
    const affected = groups.filter(x => x.related.some(y => moved.has(y.id)))
    for (let i = 0; i < affected.length; i += MoveToSavingService.groupsPerBatch) {
      await this.updateGroupBatch(affected.slice(i, i + MoveToSavingService.groupsPerBatch), moved, result)
    }
  }

  private updateGroupBatch = async (affected: RelatedMovementModel[], moved: Set<string>, result: MoveToSavingResultModel): Promise<void> => {
    const batch = this.relatedMovementService.openBatch()
    affected.forEach(group => {
      const related = group.related.map(x => ({ id: x.id, type: moved.has(x.id) ? CategoryType.saving : x.type }))
      const onlySavings = related.every(x => HelperService.isSaving(x.type))
      batch.update(this.relatedMovementService.getReferenceById(group.id!), onlySavings
        ? { related, progressType: RelatedProgressType.Saving }
        : { related })
      if (onlySavings) {
        result.savingGroups.add(group.name)
      } else {
        result.mixedGroups.add(group.name)
      }
    })
    await batch.commit()
  }

  // Same id, date, amount and memorandum; only the type, category, icon and direction change
  private moveMovements = async (movements: MovementModel[], plan: MoveToSavingPlanModel): Promise<void> => {
    for (let i = 0; i < movements.length; i += MoveToSavingService.movementsPerBatch) {
      const batch = this.movementService.openBatch()
      movements.slice(i, i + MoveToSavingService.movementsPerBatch).forEach(movement => {
        const { id, date, color, backgroundColor, categoryName, ...stored } = movement
        // A yield only fits a saving that earns interest
        const saving: MovementModel = {
          ...stored,
          type: CategoryType.saving,
          categoryId: plan.target.id,
          icon: plan.target.icon,
          amount: Math.abs(movement.amount),
          direction: plan.direction === SavingDirection.Yield && !plan.target.earnsInterest ? SavingDirection.Withdrawal : plan.direction
        }
        batch.set(this.movementService.getMovementDocumentReferenceById(CategoryType.saving, id!), saving)
        batch.delete(this.movementService.getMovementDocumentReferenceById(plan.category.type, id!))
      })
      await batch.commit()
    }
  }

  private moveRecurring = async (plan: MoveToSavingPlanModel): Promise<void> => {
    const recurring = (await firstValueFrom(this.recurringMovementService.getAll()))
      .filter(x => x.categoryId === plan.category.id)
    for (const item of recurring) {
      await this.recurringMovementService.save({
        ...item,
        type: CategoryType.saving,
        categoryId: plan.target.id,
        icon: plan.target.icon,
        direction: plan.direction
      })
    }
  }

  private hasWord = (category: CategoryModel, words: string[]): boolean => {
    const names = [category.name, this.translateService.instant(category.name) as string].map(this.normalize)
    return words.some(word => names.some(name => name.includes(word)))
  }

  private normalize = (text: string): string => (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
