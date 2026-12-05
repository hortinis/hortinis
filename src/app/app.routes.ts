import { type Routes } from '@angular/router';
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
