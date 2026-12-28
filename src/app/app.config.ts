import {
  type ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { AppLanguage } from './localization/app-language';
import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';
import { OverlayContainer } from '@angular/cdk/overlay';
import { AppOverlayContainer } from './overlay/app-overlay-container';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';

/** Local icons in `public/icons/navigation/`, prefetched by the service worker for offline use. */
const navigationIcons = [
  'back',
  'bed',
  'bell',
  'block',
  'book',
  'bulb',
  'calendar',
  'care',
  'catalog-off',
  'check',
  'chevron',
  'chevron-right',
  'chevron-up',
  'close',
  'delete',
  'drag',
  'edit',
  'error',
  'external',
  'eye',
  'feed',
  'fill',
  'flag',
  'flask',
  'gardens',
  'gauge',
  'globe',
  'guide',
  'harvest',
  'history',
  'info',
  'keyboard',
  'leaf',
  'list',
  'log',
  'menu',
  'more',
  'move',
  'moved',
  'next',
  'offline',
  'other',
  'pin',
  'plan',
  'plant',
  'plus',
  'project',
  'question',
  'resize',
  'retry',
  'rule',
  'ruler',
  'search',
  'shade',
  'shield',
  'snowflake',
  'sown',
  'sun',
  'sun-half',
  'tag',
  'tasks',
  'thermometer',
  'tune',
  'undo',
  'wait',
  'walk',
  'water',
  'weed',
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    provideRouter(routes, withComponentInputBinding()),
    { provide: OverlayContainer, useClass: AppOverlayContainer },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideAppInitializer(() => {
      inject(AppLanguage);
      const registry = inject(MatIconRegistry);
      const sanitizer = inject(DomSanitizer);

      for (const name of navigationIcons) {
        registry.addSvgIconInNamespace(
          'hortinis',
          name,
          sanitizer.bypassSecurityTrustResourceUrl(`icons/navigation/${name}.svg`),
        );
      }
    }),
  ],
};
