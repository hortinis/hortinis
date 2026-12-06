import { TestBed } from '@angular/core/testing';
import { type Clock, CLOCK, fixedClock, systemClock } from './clock';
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

  describe('after the device sleeps', () => {
    let current: Clock;
    let today: Today;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      current = fixedClock(new Date(2026, 5, 16, 22, 0));
      const clock: Clock = { now: () => current.now(), today: () => current.today() };
      TestBed.configureTestingModule({ providers: [{ provide: CLOCK, useValue: clock }] });
      today = TestBed.inject(Today);
      // The device sleeps past midnight: the clock moves on but the timer has not fired.
      current = fixedClock(new Date(2026, 5, 17, 7, 30));
    });

    it('reads the day again when the page becomes visible', () => {
      expect(today.date()).toBe('2026-06-16');

      document.dispatchEvent(new Event('visibilitychange'));

      expect(today.date()).toBe('2026-06-17');
    });

    it('reads the day again when the page is shown from the back-forward cache', () => {
      window.dispatchEvent(new Event('pageshow'));

      expect(today.date()).toBe('2026-06-17');
    });

    it('ignores the page becoming hidden', () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

      document.dispatchEvent(new Event('visibilitychange'));

      expect(today.date()).toBe('2026-06-16');
    });

    it('schedules the next midnight from the time it became visible', () => {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(vi.getTimerCount()).toBe(1);
      current = fixedClock(new Date(2026, 5, 18, 0, 0));

      vi.advanceTimersByTime((16 * 60 + 30) * 60 * 1000);

      expect(today.date()).toBe('2026-06-18');
    });

    it('stops listening with the injector', () => {
      TestBed.resetTestingModule();

      document.dispatchEvent(new Event('visibilitychange'));

      expect(today.date()).toBe('2026-06-16');
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
