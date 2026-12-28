import { TestBed } from '@angular/core/testing';
import { FrostLookup, type Town } from './frost-lookup';

const merignac: Town = {
  name: 'Mérignac',
  region: 'Gironde, Nouvelle-Aquitaine, France',
  latitude: 44.84247,
  longitude: -0.65,
};

describe('FrostLookup', () => {
  const request = vi.fn<typeof fetch>();
  const live = () => new AbortController().signal;
  const lookup = () => TestBed.inject(FrostLookup);
  const answers = (body: unknown, status = 200) =>
    request.mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const sentUrl = () => new URL(String(request.mock.calls[0]![0]));

  beforeEach(() => {
    request.mockReset();
    vi.stubGlobal('fetch', request);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('towns', () => {
    it('sends only the name, the number of results and the language, and keeps no copy', async () => {
      answers({
        generationtime_ms: 1,
        results: [
          {
            id: 1,
            name: 'Mérignac',
            latitude: 44.84247,
            longitude: -0.65,
            admin1: 'Nouvelle-Aquitaine',
            admin2: 'Gironde',
            country: 'France',
          },
          { name: 'Monaco', latitude: 43.7, longitude: 7.4, admin1: 'Monaco', country: 'Monaco' },
          { name: 'Nowhere', latitude: 1, longitude: 2 },
        ],
      });

      const found = await lookup().towns('Mérignac', 'fr', live());

      expect(found).toEqual({
        ok: true,
        value: [
          merignac,
          { name: 'Monaco', region: 'Monaco', latitude: 43.7, longitude: 7.4 },
          { name: 'Nowhere', region: '', latitude: 1, longitude: 2 },
        ],
      });
      expect(request).toHaveBeenCalledTimes(1);
      expect(sentUrl().origin + sentUrl().pathname).toBe(
        'https://geocoding-api.open-meteo.com/v1/search',
      );
      expect(Object.fromEntries(sentUrl().searchParams)).toEqual({
        name: 'Mérignac',
        count: '10',
        language: 'fr',
      });
      expect(request.mock.calls[0]![1]).toMatchObject({
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    });

    it('gives an empty list when no town is found', async () => {
      answers({ generationtime_ms: 1 });
      expect(await lookup().towns('Merinyac', 'en', live())).toEqual({ ok: true, value: [] });
    });

    it.each([
      ['a list', []],
      ['results that are not a list', { results: 'Mérignac' }],
      ['a town that is not an object', { results: [null] }],
      ['a town without a name', { results: [{ latitude: 1, longitude: 2 }] }],
      ['a town without a position', { results: [{ name: 'Mérignac', latitude: '44' }] }],
      ['a latitude out of range', { results: [{ name: 'X', latitude: 91, longitude: 2 }] }],
      ['a longitude out of range', { results: [{ name: 'X', latitude: 9, longitude: 181 }] }],
    ])('refuses %s', async (_, body) => {
      answers(body);
      expect(await lookup().towns('Mérignac', 'en', live())).toEqual({
        ok: false,
        failure: 'no-answer',
      });
    });
  });

  describe('lastFrost', () => {
    it('sends the position rounded to 0.1° and the years, nothing else', async () => {
      answers({ daily: { time: [], temperature_2m_min: [] } });

      expect(await lookup().lastFrost(merignac, live())).toEqual({
        ok: true,
        value: { kind: 'no-result' },
      });
      expect(sentUrl().origin + sentUrl().pathname).toBe(
        'https://archive-api.open-meteo.com/v1/archive',
      );
      expect(Object.fromEntries(sentUrl().searchParams)).toEqual({
        latitude: '44.8',
        longitude: '-0.6',
        start_date: '1991-01-01',
        end_date: '2020-12-31',
        daily: 'temperature_2m_min',
        timezone: 'auto',
      });
    });

    it.each([
      [51.4779, -0.0015, '51.5', '0'],
      [48.85341, 2.3488, '48.9', '2.3'],
      [40.71427, -74.00597, '40.7', '-74'],
    ])('rounds %s, %s', async (latitude, longitude, sentLatitude, sentLongitude) => {
      answers({});
      await lookup().lastFrost({ ...merignac, latitude, longitude }, live());
      expect(sentUrl().searchParams.get('latitude')).toBe(sentLatitude);
      expect(sentUrl().searchParams.get('longitude')).toBe(sentLongitude);
    });

    it('works out the date from the minimums', async () => {
      const time: string[] = [];
      for (let day = Date.UTC(1991, 0, 1); day <= Date.UTC(2020, 11, 31); day += 86_400_000) {
        time.push(new Date(day).toISOString().slice(0, 10));
      }
      const temperature_2m_min = time.map((day) => (day.endsWith('-03-06') ? -0.4 : 3.2));
      answers({ latitude: 44.8, daily: { time, temperature_2m_min } });

      expect(await lookup().lastFrost(merignac, live())).toEqual({
        ok: true,
        value: { kind: 'date', month: 3, day: 6 },
      });
    });

    it('sends nothing for a town in the southern hemisphere', async () => {
      expect(await lookup().lastFrost({ ...merignac, latitude: -33.9 }, live())).toEqual({
        ok: false,
        failure: 'southern',
      });
      expect(request).not.toHaveBeenCalled();
    });

    it.each([
      ['no days', {}],
      ['no temperatures', { daily: { time: ['1991-01-01'] } }],
      [
        'lists of unequal length',
        { daily: { time: ['1991-01-01', '1991-01-02'], temperature_2m_min: [1] } },
      ],
      ['a day in another form', { daily: { time: [662688000], temperature_2m_min: [1] } }],
      ['a temperature in words', { daily: { time: ['1991-01-01'], temperature_2m_min: ['1'] } }],
    ])('refuses %s', async (_, body) => {
      answers(body);
      expect(await lookup().lastFrost(merignac, live())).toEqual({
        ok: false,
        failure: 'no-answer',
      });
    });
  });

  describe('without an answer', () => {
    const failed = { ok: false, failure: 'no-answer' };

    it.each([400, 429, 500])('says so for a status %s', async (status) => {
      answers({ results: [] }, status);
      expect(await lookup().towns('Mérignac', 'en', live())).toEqual(failed);
    });

    it('says so offline and for text that is not JSON', async () => {
      request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      expect(await lookup().towns('Mérignac', 'en', live())).toEqual(failed);
      request.mockResolvedValueOnce(new Response('<html>'));
      expect(await lookup().towns('Mérignac', 'en', live())).toEqual(failed);
    });

    /** A request that ends only when its signal does. */
    const pending = () =>
      request.mockImplementation(
        (_, options) =>
          new Promise((_resolve, reject) => {
            const signal = options!.signal!;
            signal.addEventListener('abort', () => reject(signal.reason));
          }),
      );

    it('stops the request when it is cancelled', async () => {
      pending();
      const cancel = new AbortController();
      const found = lookup().towns('Mérignac', 'en', cancel.signal);
      cancel.abort();
      expect(await found).toEqual(failed);
      expect(request.mock.calls[0]![1]!.signal!.aborted).toBe(true);
    });

    it('stops waiting after 30 seconds', async () => {
      pending();
      const late = new AbortController();
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(late.signal);
      const read = lookup().lastFrost(merignac, live());
      expect(timeout).toHaveBeenCalledWith(30_000);
      late.abort();
      expect(await read).toEqual(failed);
    });
  });
});
