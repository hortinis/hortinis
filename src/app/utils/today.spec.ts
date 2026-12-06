import { TestBed } from '@angular/core/testing';
import { CLOCK, fixedClock, systemClock } from './clock';
import { Today } from './today';

describe('Today', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on the clock’s local day', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 9, 30)) }],
    });

    expect(TestBed.inject(Today).date()).toBe('2026-06-16');
  });

  it('changes at local midnight while the page stays open', () => {
    vi.useFakeTimers({ now: new Date(2026, 5, 16, 23, 59, 59, 500) });
    TestBed.configureTestingModule({ providers: [{ provide: CLOCK, useValue: systemClock }] });
    const today = TestBed.inject(Today);
    expect(today.date()).toBe('2026-06-16');

    vi.advanceTimersByTime(499);
    expect(today.date()).toBe('2026-06-16');

    vi.advanceTimersByTime(1);
    expect(today.date()).toBe('2026-06-17');

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(today.date()).toBe('2026-06-18');
  });

  it('crosses a year end and stops its timer with the injector', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 31, 23, 0) });
    TestBed.configureTestingModule({ providers: [{ provide: CLOCK, useValue: systemClock }] });
    const today = TestBed.inject(Today);

    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(today.date()).toBe('2027-01-01');

    TestBed.resetTestingModule();
    expect(vi.getTimerCount()).toBe(0);
  });
});
