import { MediaMatcher } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { Device } from './device';

/** Evaluates `(min-width: Npx)` queries against a fixed viewport width. */
function viewport(width: number): Partial<MediaMatcher> {
  return {
    matchMedia: (query: string) => {
      const minimum = Number(/\(min-width: (\d+)px\)/.exec(query)?.[1]);
      return {
        matches: width >= minimum,
        media: query,
        addListener: () => undefined,
        removeListener: () => undefined,
      } as unknown as MediaQueryList;
    },
  };
}

describe('Device', () => {
  it.each([
    [320, false],
    [759, false],
    [760, true],
    [1366, true],
  ])('at %i px is wide: %s', (width, wide) => {
    TestBed.configureTestingModule({
      providers: [{ provide: MediaMatcher, useValue: viewport(width) }],
    });

    expect(TestBed.inject(Device).wide()).toBe(wide);
  });
});
