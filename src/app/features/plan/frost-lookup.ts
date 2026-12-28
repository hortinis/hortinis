import { Service } from '@angular/core';
import { type Language } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { type FrostResult, frostYears, isSouthern, lastSpringFrost } from './last-frost.rule';

const townsUrl = 'https://geocoding-api.open-meteo.com/v1/search';
const weatherUrl = 'https://archive-api.open-meteo.com/v1/archive';
const townCount = 10;
/** Without a full answer after this time in ms, the provider counts as not answering. */
const timeout = 30_000;

/** A town the provider found, kept only while the lookup is open. */
export interface Town {
  name: string;
  /** Its region and country: "Gironde, Nouvelle-Aquitaine, France". */
  region: string;
  latitude: number;
  longitude: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDegrees(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Math.abs(value) <= limit;
}

/** The towns of an answer, or `undefined` when it is not one. No town found has no `results`. */
function readTowns(answer: unknown): Town[] | undefined {
  if (!isRecord(answer)) {
    return undefined;
  }
  const results: unknown = answer['results'] ?? [];
  if (!Array.isArray(results)) {
    return undefined;
  }
  const towns: Town[] = [];
  for (const result of results as unknown[]) {
    if (!isRecord(result)) {
      return undefined;
    }
    const { name, latitude, longitude, admin2, admin1, country } = result;
    if (typeof name !== 'string' || !isDegrees(latitude, 90) || !isDegrees(longitude, 180)) {
      return undefined;
    }
    const places = [admin2, admin1, country].filter(
      (place): place is string => typeof place === 'string' && place !== '',
    );
    towns.push({ name, region: [...new Set(places)].join(', '), latitude, longitude });
  }
  return towns;
}

/** The days and their minimums in an answer, or `undefined` when it is not one. */
function readMinimums(
  answer: unknown,
): { days: string[]; minimums: (number | null)[] } | undefined {
  const daily = isRecord(answer) ? answer['daily'] : undefined;
  if (!isRecord(daily)) {
    return undefined;
  }
  const days: unknown = daily['time'];
  const minimums: unknown = daily['temperature_2m_min'];
  const valid =
    Array.isArray(days) &&
    Array.isArray(minimums) &&
    days.length === minimums.length &&
    days.every((day) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) &&
    minimums.every((minimum) => minimum === null || typeof minimum === 'number');
  return valid ? { days: days as string[], minimums: minimums as (number | null)[] } : undefined;
}

/** Rounded to 0.1°, about 10 km, so the position does not point at the garden. */
function rounded(degrees: number): string {
  return String(Math.round(degrees * 10) / 10);
}

/**
 * Looks up the last spring frost near a town with Open-Meteo, only when the gardener asks
 * (ADR-0027). It is the only code that calls the provider, and it stores and logs nothing.
 */
@Service()
export class FrostLookup {
  /** Sends the town name. The list is empty when no town is found. */
  async towns(
    name: string,
    language: Language,
    signal: AbortSignal,
  ): Promise<CommandResult<'no-answer', Town[]>> {
    const parameters = { name, count: String(townCount), language };
    const towns = readTowns(await this.read(townsUrl, parameters, signal));
    return towns ? { ok: true, value: towns } : { ok: false, failure: 'no-answer' };
  }

  /** Sends the town's rounded position, unless it is in the southern hemisphere. */
  async lastFrost(
    town: Town,
    signal: AbortSignal,
  ): Promise<CommandResult<'no-answer' | 'southern', FrostResult>> {
    if (isSouthern(town.latitude)) {
      return { ok: false, failure: 'southern' };
    }
    const parameters = {
      latitude: rounded(town.latitude),
      longitude: rounded(town.longitude),
      start_date: `${frostYears.first}-01-01`,
      end_date: `${frostYears.last}-12-31`,
      daily: 'temperature_2m_min',
      timezone: 'auto',
    };
    const answer = readMinimums(await this.read(weatherUrl, parameters, signal));
    return answer
      ? { ok: true, value: lastSpringFrost(answer.days, answer.minimums) }
      : { ok: false, failure: 'no-answer' };
  }

  /** The JSON answer, or `undefined` without one: offline, cancelled, too late or an error. */
  private async read(
    url: string,
    parameters: Record<string, string>,
    signal: AbortSignal,
  ): Promise<unknown> {
    try {
      const response = await fetch(`${url}?${new URLSearchParams(parameters)}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        // The browser keeps no copy of the town or its position.
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  }
}
