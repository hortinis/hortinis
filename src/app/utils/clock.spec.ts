import { TestBed } from '@angular/core/testing';
import { CLOCK, fixedClock, systemClock } from './clock';

describe('Clock', () => {
  it('uses the system clock by default', () => {
    expect(TestBed.inject(CLOCK)).toBe(systemClock);
  });

  it('can be replaced by a fixed clock', () => {
    const instant = new Date(2026, 10, 28, 9, 30);
    TestBed.configureTestingModule({
      providers: [{ provide: CLOCK, useValue: fixedClock(instant) }],
    });
    const clock = TestBed.inject(CLOCK);
    expect(clock.today()).toBe('2026-11-28');
    expect(clock.now()).toEqual(instant);
    expect(clock.now()).not.toBe(clock.now());
  });
});
