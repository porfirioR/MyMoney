import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { CategoryConfigurationComponent } from './components/category-configuration/category-configuration.component';
import { UpsertCategoryComponent } from './components/upsert-category/upsert-category.component';
import { PrincipalComponent } from './components/principal/principal.component';
import { RegisterMovementComponent } from './components/register-movement/register-movement.component';
import { LoginComponent } from './components/login/login.component';
import { MoveMovementsComponent } from './components/move-movements/move-movements.component';
import { MovementDetailComponent } from './components/movement-detail/movement-detail.component';
// Export and import a whole account (backup JSON), and the file that my-events imports (my-events epic #213)
import { BackupComponent } from './components/backup/backup.component';
import { RecurringMovementsComponent } from './components/recurring-movements/recurring-movements.component';
import { LogoutComponent } from './components/logout/logout.component';
import { ReportMonthComponent } from './components/report-month/report-month.component';
import { AboutUsComponent } from './components/about-us/about-us.component';
import { ConfigurationComponent } from './components/configuration/configuration.component';
import { AnnualReportComponent } from './components/annual-report/annual-report.component';
import { UserGuard } from './guards/user.guard';
import { APP_NAME } from './constants/app.constants';
import { GoalsComponent } from './components/goals/goals.component';
import { GoalDetailComponent } from './components/goal-detail/goal-detail.component';
import { ConfigResolver } from './resolvers/config.resolver';

const routes: Routes = [
  {
    path: '',
    component: PrincipalComponent,
    canActivate: [UserGuard],
    title: APP_NAME
  },
  {
    path: 'category',
    canActivate: [UserGuard],
    component: CategoryConfigurationComponent,
    title: 'Category'
  },
  {
    path: 'category/move-movements',
    canActivate: [UserGuard],
    component: MoveMovementsComponent,
    title: 'move-to-saving.title'
  },
  // "Unir categorías" became part of "Mover movimientos"
  {
    path: 'category/merge',
    redirectTo: 'category/move-movements'
  },
  { path: 'category/move-to-saving', redirectTo: 'category/move-movements' },
  {
    path: 'category/new-category/:type',
    canActivate: [UserGuard],
    component: UpsertCategoryComponent,
    title: 'New category'
  },
  {
    path: 'category/edit-category/:id',
    canActivate: [UserGuard],
    component: UpsertCategoryComponent,
    title: 'Edit category'
  },
  {
    path: 'register-movement',
    canActivate: [UserGuard],
    component: RegisterMovementComponent,
    title: 'Register movement'
  },
  {
    path: 'details/:id',
    canActivate: [UserGuard],
    component: MovementDetailComponent,
    title: 'Details'
  },
  {
    path: 'movement-update/:id',
    canActivate: [UserGuard],
    component: RegisterMovementComponent,
    title: 'Movement update'
  },
  {
    path: 'recurring-movements',
    canActivate: [UserGuard],
    component: RecurringMovementsComponent,
    title: 'recurring-messages.title'
  },
  {
    path: 'backup',
    canActivate: [UserGuard],
    component: BackupComponent,
    title: 'Backup'
  },
  // Old addresses of the screens that the backup replaced
  {
    path: 'export',
    redirectTo: 'backup'
  },
  {
    path: 'import',
    redirectTo: 'backup'
  },
  {
    path: 'report-month/:type',
    canActivate: [UserGuard],
    component: ReportMonthComponent,
    title: 'Report'
  },
  {
    path: 'about-us',
    canActivate: [UserGuard],
    component: AboutUsComponent,
    title: 'About us'
  },
  {
    path: 'configuration',
    canActivate: [UserGuard],
    component: ConfigurationComponent,
    title: 'Configuration'
  },
  {
    path: 'annual-report/:year',
    canActivate: [UserGuard],
    component: AnnualReportComponent,
    title: 'Annual Report'
  },
  // Goals & tracking (formerly "related movements")
  {
    path: 'goals',
    canActivate: [UserGuard],
    component: GoalsComponent,
    title: 'Related Mov.'
  },
  {
    path: 'goals/new',
    canActivate: [UserGuard],
    component: GoalDetailComponent,
    title: 'groups.new',
    resolve: {
      config: ConfigResolver
    }
  },
  {
    path: 'goals/:id',
    canActivate: [UserGuard],
    component: GoalDetailComponent,
    title: 'Related Mov.',
    resolve: {
      config: ConfigResolver
    }
  },
  // Old links (bookmarks, installed app shortcuts) keep working
  { path: 'related-movements', redirectTo: 'goals' },
  { path: 'related-movements/add', redirectTo: 'goals/new' },
  { path: 'related-movements/update/:id', redirectTo: 'goals/:id' },
  {
    path: 'login',
    component: LoginComponent,
    title: 'Login'
  },
  {
    path: 'logout',
    component: LogoutComponent,
    title: 'Logout'
  },
  {
    path: 'home',
    redirectTo: ''
  },
  // Unknown URLs go to the main screen instead of a blank page
  {
    path: '**',
    redirectTo: ''
  }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
