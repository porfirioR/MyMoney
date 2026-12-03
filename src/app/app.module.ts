import { LOCALE_ID, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';

import { AppRoutingModule } from './app.routing';
import { AppComponent } from './app.component';
import { ServiceWorkerModule } from '@angular/service-worker';
import { environment } from '../environments/environment';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { PrincipalComponent } from './components/principal/principal.component';

import { MatToolbarModule } from '@angular/material/toolbar';
import { MatIconModule } from '@angular/material/icon';
import { MatLegacyButtonModule as MatButtonModule } from '@angular/material/legacy-button';
import { MatLegacyCardModule as MatCardModule } from '@angular/material/legacy-card';
import { MatDividerModule } from '@angular/material/divider';
import { MatLegacyFormFieldModule as MatFormFieldModule } from '@angular/material/legacy-form-field';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatLegacyInputModule as MatInputModule } from '@angular/material/legacy-input';
import { MatLegacySelectModule as MatSelectModule } from '@angular/material/legacy-select';
import { MatLegacyTabsModule as MatTabsModule } from '@angular/material/legacy-tabs';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatLegacyProgressBarModule as MatProgressBarModule } from '@angular/material/legacy-progress-bar';
import { MatLegacyMenuModule as MatMenuModule } from '@angular/material/legacy-menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatRippleModule } from '@angular/material/core';
import { MatLegacyDialogModule as MatDialogModule } from '@angular/material/legacy-dialog';
import { MatLegacyListModule as MatListModule } from '@angular/material/legacy-list';
import { MatLegacySnackBarModule as MatSnackBarModule } from '@angular/material/legacy-snack-bar';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatLegacyCheckboxModule as MatCheckboxModule } from '@angular/material/legacy-checkbox';
import { MatButtonToggleModule } from '@angular/material/button-toggle';

import { SelectYearMonthComponent } from './components/select-year-mount/select-year-month.component';
import { SideNavComponent } from './components/side-nav/side-nav.component';
import { CategoryConfigurationComponent } from './components/category-configuration/category-configuration.component';
import { CategoryRowComponent } from './components/category-row/category-row.component';
import { UpsertCategoryComponent } from './components/upsert-category/upsert-category.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RegisterMovementComponent } from './components/register-movement/register-movement.component';
import { getApp, initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { provideAuth,getAuth } from '@angular/fire/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, provideFirestore } from '@angular/fire/firestore';
import { LoginComponent } from './components/login/login.component';
import { MovementComponent } from './components/movement/movement.component';

import localEs from '@angular/common/locales/es'
import localeEn from '@angular/common/locales/en';
import { registerLocaleData } from '@angular/common'
import { MovementDetailComponent } from './components/movement-detail/movement-detail.component';
import { MoveToSavingComponent } from './components/move-to-saving/move-to-saving.component';
import { MergeCategoriesComponent } from './components/merge-categories/merge-categories.component';
import { DialogDeleteComponent } from './components/dialog-delete/dialog-delete.component';
import { LogoutComponent } from './components/logout/logout.component';
import { BackupComponent } from './components/backup/backup.component';
import { UserGuard } from './guards/user.guard';
import { UserService } from './services/user.service';
import { NgChartsModule } from 'ng2-charts';
import { ReportMonthComponent } from './components/report-month/report-month.component';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { TranslateHttpLoader } from '@ngx-translate/http-loader';
import { CustomColorDirective } from './directive/custom-color.directive';
import { AboutUsComponent } from './components/about-us/about-us.component';
import { ConfigurationComponent } from './components/configuration/configuration.component';
import { EnumArrayLoopPipe } from './directive/enum-array-loop.pipe';
import { AnnualReportComponent } from './components/annual-report/annual-report.component';
import { StoreModule } from '@ngrx/store';
import { StoreDevtoolsModule } from '@ngrx/store-devtools';
import { NgxMaskDirective, NgxMaskPipe, provideEnvironmentNgxMask } from 'ngx-mask';
import { RelatedMovementsComponent } from './components/related-movements/related-movements.component';
import { UpsertRelatedMovementComponent } from './components/upsert-related-movement/upsert-related-movement.component';
import { RelatedMovementDetailComponent } from './components/related-movement-detail/related-movement-detail.component';
import { DialogAddMovementComponent } from './components/dialog-add-movement/dialog-add-movement.component';
import { MatLegacyChipsModule as MatChipsModule } from '@angular/material/legacy-chips';
import { MatLegacyAutocompleteModule as MatAutocompleteModule } from '@angular/material/legacy-autocomplete';
import { DialogCalculatorComponent } from './components/dialog-calculator/dialog-calculator.component';
import { TitleStrategy } from '@angular/router';
import { PageTitleStrategyService } from './services/page-title-strategy.service';
import { PageLayoutComponent } from './components/page-layout/page-layout.component';
import { SkeletonComponent } from './components/skeleton/skeleton.component';
import { SearchBoxComponent } from './components/search-box/search-box.component';
import { ComparisonChipComponent } from './components/comparison-chip/comparison-chip.component';
import { RecurringMovementsComponent } from './components/recurring-movements/recurring-movements.component';
import { DialogLoadRecurringComponent } from './components/dialog-load-recurring/dialog-load-recurring.component';
import { DialogEditRecurringComponent } from './components/dialog-edit-recurring/dialog-edit-recurring.component';

registerLocaleData(localEs, 'es')
registerLocaleData(localeEn, 'en')


@NgModule({
  declarations: [
    MoveToSavingComponent,
    MergeCategoriesComponent,
    AppComponent,
    PrincipalComponent,
    SelectYearMonthComponent,
    SideNavComponent,
    CategoryConfigurationComponent,
    CategoryRowComponent,
    UpsertCategoryComponent,
    RegisterMovementComponent,
    LoginComponent,
    MovementComponent,
    MovementDetailComponent,
    DialogDeleteComponent,
    BackupComponent,
    LogoutComponent,
    ReportMonthComponent,
    AboutUsComponent,
    ConfigurationComponent,
    CustomColorDirective,
    EnumArrayLoopPipe,
    AnnualReportComponent,
    RelatedMovementsComponent,
    UpsertRelatedMovementComponent,
    RelatedMovementDetailComponent,
    DialogAddMovementComponent,
    DialogCalculatorComponent,
    PageLayoutComponent,
    SkeletonComponent,
    SearchBoxComponent,
    ComparisonChipComponent,
    RecurringMovementsComponent,
    DialogLoadRecurringComponent,
    DialogEditRecurringComponent
  ],
  imports: [
    BrowserModule,
    HttpClientModule,
    TranslateModule.forRoot({
      loader: {
        provide: TranslateLoader,
        useFactory: HttpLoaderFactory,
        deps: [HttpClient]
      }
    }),
    AppRoutingModule,
    ServiceWorkerModule.register('ngsw-worker.js', {
      enabled: environment.production,
      registrationStrategy: 'registerWhenStable:30000',
    }),
    BrowserAnimationsModule,
    FormsModule,
    ReactiveFormsModule,
    NgChartsModule,
    MatToolbarModule,
    MatIconModule,
    MatTabsModule,
    MatCardModule,
    MatButtonModule,
    MatDividerModule,
    MatInputModule,
    MatGridListModule,
    MatFormFieldModule,
    MatSelectModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatProgressBarModule,
    MatMenuModule,
    MatSidenavModule,
    MatRippleModule,
    MatDialogModule,
    MatListModule,
    MatSnackBarModule,
    MatExpansionModule,
    MatChipsModule,
    MatAutocompleteModule,
    MatCheckboxModule,
    MatButtonToggleModule,
    NgxMaskDirective,
    NgxMaskPipe,
    provideFirebaseApp(() => initializeApp(environment.firebase)),
    provideAuth(() => getAuth()),
    // The data stays in the browser: reloading asks the server only for what changed (fewer reads), and it works offline.
    // Several tabs open share the same cache
    provideFirestore(() => initializeFirestore(getApp(), { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })),
    StoreModule.forRoot({}, {}),
    StoreDevtoolsModule.instrument({ maxAge: 25, logOnly: !environment.production })
  ],
  providers: [
    { provide: LOCALE_ID, useValue: 'es' },
    { provide: LOCALE_ID, useValue: 'en' },
    UserService,
    UserGuard,
    provideEnvironmentNgxMask(),
    {
      provide: TitleStrategy,
      useClass: PageTitleStrategyService,
    },
  ],
  bootstrap: [AppComponent],
  exports: []
})
export class AppModule {}

export function HttpLoaderFactory(http: HttpClient): TranslateHttpLoader {
  return new TranslateHttpLoader(http, './assets/i18n/', '.json');
}
