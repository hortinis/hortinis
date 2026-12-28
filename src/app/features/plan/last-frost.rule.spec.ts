import { isSouthern, lastSpringFrost, yearlyDayText } from './last-frost.rule';

/** Every day of 1991 to 2020 at 5 °C, except the days `minimum` gives another value. */
function weather(minimum: (year: number, monthDay: string) => number | null | undefined) {
  const days: string[] = [];
  const minimums: (number | null)[] = [];
  const end = Date.UTC(2020, 11, 31);
  for (let time = Date.UTC(1991, 0, 1); time <= end; time += 86_400_000) {
    const day = new Date(time).toISOString().slice(0, 10);
    const value = minimum(Number(day.slice(0, 4)), day.slice(5));
    days.push(day);
    minimums.push(value === undefined ? 5 : value);
  }
  return [days, minimums] as const;
}

describe('lastSpringFrost', () => {
  it('takes the last day at or below 0 °C of each year', () => {
    const read = weather((_, day) =>
      day === '01-10' || day === '03-06' ? 0 : day === '03-20' ? 0.1 : undefined,
    );
    expect(lastSpringFrost(...read)).toEqual({ kind: 'date', month: 3, day: 6 });
  });

  it('averages the years, rounded to a day', () => {
    // 15 years on 1 April and 15 on 10 April: 5.5 April.
    const read = weather((year, day) => (day === (year % 2 ? '04-01' : '04-10') ? -2 : undefined));
    expect(lastSpringFrost(...read)).toEqual({ kind: 'date', month: 4, day: 6 });
  });

  it.each([
    ['02-28', { kind: 'date', month: 2, day: 28 }],
    ['03-01', { kind: 'date', month: 3, day: 1 }],
  ])('does not shift %s in leap years', (frost, expected) => {
    expect(lastSpringFrost(...weather((_, day) => (day === frost ? -1 : undefined)))).toEqual(
      expected,
    );
  });

  it('never gives 29 February', () => {
    const read = weather((year, day) =>
      day === (year % 4 === 0 ? '02-29' : '02-28') ? -1 : undefined,
    );
    expect(lastSpringFrost(...read)).toEqual({ kind: 'date', month: 2, day: 28 });
  });

  it('counts 30 June but not 1 July', () => {
    expect(lastSpringFrost(...weather((_, day) => (day === '06-30' ? 0 : undefined)))).toEqual({
      kind: 'date',
      month: 6,
      day: 30,
    });
    expect(lastSpringFrost(...weather((_, day) => (day >= '07-01' ? -5 : undefined)))).toEqual({
      kind: 'none',
    });
  });

  it('needs 15 years with a frost, and leaves the others out of the average', () => {
    const frostUntil = (last: number) =>
      weather((year, day) => (year <= last && day === '03-15' ? -1 : undefined));
    expect(lastSpringFrost(...frostUntil(2004))).toEqual({ kind: 'none' });
    expect(lastSpringFrost(...frostUntil(2005))).toEqual({ kind: 'date', month: 3, day: 15 });
  });

  it('gives no result with more than 5% of the spring days missing', () => {
    // 5% of 5,438 days is 271.9.
    const missing = (count: number) => {
      let left = count;
      return weather((_, day) => {
        if (day >= '05-01' && day <= '06-30' && left > 0) {
          left--;
          return null;
        }
        return day === '03-06' ? -1 : undefined;
      });
    };
    expect(lastSpringFrost(...missing(271))).toEqual({ kind: 'date', month: 3, day: 6 });
    expect(lastSpringFrost(...missing(272))).toEqual({ kind: 'no-result' });
  });

  it('gives no result without any day, and ignores days missing after June', () => {
    expect(lastSpringFrost([], [])).toEqual({ kind: 'no-result' });
    const read = weather((_, day) => (day >= '07-01' ? null : day === '03-06' ? -1 : undefined));
    expect(lastSpringFrost(...read)).toEqual({ kind: 'date', month: 3, day: 6 });
  });
});

describe('isSouthern', () => {
  it.each([
    [44.8, false],
    [0, false],
    [-0.01, true],
    [-33.9, true],
  ])('%s° is southern: %s', (latitude, southern) => {
    expect(isSouthern(latitude)).toBe(southern);
  });
});

describe('yearlyDayText', () => {
  it('writes the day in both languages', () => {
    expect(yearlyDayText(3, 6, 'en-GB')).toBe('6 March');
    expect(yearlyDayText(3, 6, 'fr')).toBe('6 mars');
  });
});
