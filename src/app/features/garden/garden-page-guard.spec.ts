import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlSegment } from '@angular/router';
import { WalkNavigation } from '../walk/walk-navigation';
import { gardenPageGuard, gardenPageMatcher } from './garden-page-guard';

describe('gardenPageMatcher', () => {
  const match = (url: string, child?: 'season') =>
    gardenPageMatcher('plan', child)(url.split('/').map((path) => new UrlSegment(path, {})))
      ?.posParams;

  it('matches a page with or without its garden, and a child page with one', () => {
    expect(match('plan')).toEqual({});
    expect(match('plan/g1')).toHaveProperty('gardenId');
    expect(match('plan/g1/season')).toBeUndefined();
    expect(match('plan/g1/season', 'season')).toHaveProperty('gardenId');
    expect(match('plan/g1', 'season')).toBeUndefined();
    expect(match('plan/g1/other', 'season')).toBeUndefined();
    expect(match('plan/g1/season/more', 'season')).toBeUndefined();
  });
});

describe('gardenPageGuard', () => {
  it.each([
    ['/plan/g1/season', '/plan/g1/season'],
    ['/plan/g1/season?gardenId=g2', '/plan/g1/season'],
    ['/plan/g1/season;gardenId=g2', '/plan/g1/season'],
    ['/plan/gone/season', '/plan/g1'],
    ['/plan/gone', '/plan/g1'],
  ])('opens %s as %s', async (requested, opened) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WalkNavigation,
          useValue: { resolve: async () => ['/walk', 'g1'] },
        },
        provideRouter([
          { matcher: gardenPageMatcher('plan'), canActivate: [gardenPageGuard], children: [] },
          {
            matcher: gardenPageMatcher('plan', 'season'),
            canActivate: [gardenPageGuard],
            children: [],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);

    await router.navigateByUrl(requested);

    expect(router.url).toBe(opened);
  });
});
