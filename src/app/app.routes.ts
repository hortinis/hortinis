import { type Routes } from '@angular/router';
import { gardenPageGuard, gardenPageMatcher } from './features/garden/garden-page-guard';
import { walkGuard, walkMatcher } from './features/walk/walk-navigation';
import { Layout } from './layout/layout';

const walk = async () => import('./features/walk/walk').then(({ Walk }) => Walk);

export const routes: Routes = [
  {
    path: '',
    component: Layout,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'walk' },
      {
        matcher: walkMatcher,
        canActivate: [walkGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: walk,
      },
      {
        matcher: gardenPageMatcher('tasks'),
        canActivate: [gardenPageGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: async () => import('./features/task/tasks').then(({ Tasks }) => Tasks),
      },
      {
        matcher: gardenPageMatcher('plan'),
        canActivate: [gardenPageGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: async () => import('./features/plan/plan').then(({ Plan }) => Plan),
      },
      {
        matcher: gardenPageMatcher('plan', 'season'),
        canActivate: [gardenPageGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: async () => import('./features/season/season').then(({ Season }) => Season),
      },
      {
        matcher: gardenPageMatcher('history'),
        canActivate: [gardenPageGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: async () =>
          import('./features/activity/history').then(({ History }) => History),
      },
      {
        path: 'gardens',
        loadComponent: async () => import('./features/garden/garden').then(({ Garden }) => Garden),
      },
      {
        path: 'catalog-preview',
        loadComponent: async () =>
          import('./features/catalog-preview/catalog-preview').then(
            ({ CatalogPreview }) => CatalogPreview,
          ),
      },
    ],
  },
  { path: '**', redirectTo: 'walk' },
];
