import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { ConfigurationService } from '../../services/configuration.service';
import { UserService } from '../../services/user.service';
import { LanguageService } from '../../services/language.service';
import { NotificationService } from '../../services/notification.service';
import { ThemeService } from '../../services/theme.service';
import { ThemeType } from '../../enums/theme-type.enum';
import { LanguageType } from '../../enums/language-type.enum';
import { NumberType } from '../../enums/number-type.enum';
import { ConfigurationModel } from '../../models/configuration.model';
import { ConfigurationForm } from '../../forms/configuration.form';
import { MonthType } from '../../enums/month-type.enum';
import { HelperService } from '../../services/helper.service';

@Component({
  selector: 'app-configuration',
  templateUrl: './configuration.component.html',
  styleUrls: ['./configuration.component.scss']
})
export class ConfigurationComponent implements OnInit, OnDestroy {
  protected numberType = NumberType
  protected languages = LanguageType
  protected themes = Object.values(ThemeType)
  protected amount = 1000000000
  protected saving = false
  protected date = new Date()
  protected formGroup: FormGroup<ConfigurationForm> = new FormGroup<ConfigurationForm>({
    id: new FormControl(),
    number: new FormControl(this.numberType.English),
    language: new FormControl(this.languages.English),
    theme: new FormControl(ThemeType.System),
    carryOver: new FormControl(false, { nonNullable: true }),
    carryOverMonth: new FormControl(new Date().getMonth(), { nonNullable: true }),
    carryOverYear: new FormControl(new Date().getFullYear(), { nonNullable: true }),
    carryOverInitial: new FormControl<number | null>(0, [Validators.min(-999999999999), Validators.max(999999999999)]),
  })
  // Carried balance: from which month, between the first year with movements and the current one
  protected months = Object.keys(MonthType).filter(x => isNaN(Number(x)))
  protected years = Array.from({ length: new Date().getFullYear() - 2018 + 1 }, (_, i) => new Date().getFullYear() - i)
  protected mask = 'separator.0'
  protected thousandSeparator = ','
  private savedLanguage = LanguageType.English
  private savedTheme = ThemeType.System
  private saved = false

  constructor(
    private readonly configurationService: ConfigurationService,
    private readonly userService: UserService,
    private readonly languageService: LanguageService,
    private readonly notificationService: NotificationService,
    private readonly themeService: ThemeService,
    private router: Router,
  ) { }

  ngOnInit(): void {
    const config = this.userService.item!.userConfiguration
    this.savedLanguage = config.language
    this.formGroup.controls.id.setValue(config.id ?? null)
    this.formGroup.controls.number.setValue(config.number)
    this.formGroup.controls.language.setValue(config.language)
    this.savedTheme = this.themeService.preference
    this.formGroup.controls.theme.setValue(this.savedTheme)
    ;[this.mask, this.thousandSeparator] = HelperService.getMarkValues(config)
    this.formGroup.controls.carryOver.setValue(!!config.carryOver)
    this.formGroup.controls.carryOverInitial.setValue(config.carryOverInitial ?? 0)
    const [year, month] = (config.carryOverStart ?? '').split('-').map(Number)
    if (year && month) {
      this.formGroup.controls.carryOverYear.setValue(year)
      this.formGroup.controls.carryOverMonth.setValue(month - 1)
    }
    // The screen previews the chosen language and theme; they are undone on leave unless saved
    this.formGroup.controls.language.valueChanges.subscribe({
      next: (language) => this.languageService.use(language as LanguageType)
    })
    this.formGroup.controls.theme.valueChanges.subscribe({
      next: (theme) => this.themeService.use(theme!)
    })
  }

  ngOnDestroy(): void {
    if (this.saved) { return }
    if (this.languageService.current !== this.savedLanguage) {
      this.languageService.use(this.savedLanguage)
    }
    if (this.themeService.preference !== this.savedTheme) {
      this.themeService.use(this.savedTheme)
    }
  }

  protected exit = (): void => {
    this.router.navigate([''])
  }

  protected save = (): void => {
    if (this.formGroup.invalid || this.saving) { return }
    this.saving = true
    const value = this.formGroup.getRawValue()
    const current = this.userService.item?.userConfiguration
    // Settings that are not in this form (like the dismissed notice to move savings) are kept.
    // Turning off the carried balance keeps its month and initial balance, for when it is turned on again
    const month = String(value.carryOverMonth + 1).padStart(2, '0')
    const fields: Partial<ConfigurationModel> = {
      id: value.id ?? undefined,
      number: value.number as NumberType,
      language: value.language as LanguageType,
      theme: value.theme ?? undefined,
      moveToSavingDismissed: current?.moveToSavingDismissed || undefined,
      carryOver: value.carryOver,
      carryOverStart: value.carryOver ? `${value.carryOverYear}-${month}` : current?.carryOverStart,
      carryOverInitial: value.carryOver ? Number(value.carryOverInitial ?? 0) || 0 : current?.carryOverInitial
    }
    // Firestore does not accept undefined fields
    const request = Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== undefined)) as unknown as ConfigurationModel
    this.configurationService.upsert(request).then((reference) => {
      request.id = request.id ?? reference?.id
      // The other screens read the configuration from memory, so it is updated right away
      this.userService.setConfiguration(request)
      this.saved = true
      this.notificationService.message(`User configuration was ${this.formGroup.value.id ? 'updated' : 'created'}`)
      this.exit()
    }).catch(e => {
      this.saving = false
      this.notificationService.error(e)
    })
  }
}
