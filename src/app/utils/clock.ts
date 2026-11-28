import { InjectionToken } from '@angular/core';
import { type LocalDate, toLocalDate } from './local-date.rule';

/**
 * The only source of the current time (ADR-0024). Services read it and pass the values to
 * pure rules, so tests can control the date.
 */
export interface Clock {
  now(): Date;
  today(): LocalDate;
}

export const systemClock: Clock = {
  now: () => new Date(),
  today: () => toLocalDate(new Date()),
};

export const CLOCK = new InjectionToken<Clock>('Hortinis clock', {
  providedIn: 'root',
  factory: () => systemClock,
});

/** A clock fixed at the given instant, for tests and previews. */
export function fixedClock(instant: Date): Clock {
  return {
    now: () => new Date(instant),
    today: () => toLocalDate(instant),
  };
}
