import { catalogWindows, nextOccurrence } from './catalog-windows.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type CatalogRecord, type SubjectRecords } from '../suggestion/catalog-evidence.rule';
import { type EvidenceScope } from '../suggestion';

const dates = {
  type: 'calendar-date-window',
  start: { day: 15, month: 4 },
  end: { day: 16, month: 6 },
};

function rule(id: string, fields: Record<string, unknown> = {}): CatalogRecord {
  return {
    id,
    status: 'active',
    action: 'establish_outdoors',
    contextId: 'context',
    reviewId: 'accepted',
    evidenceReferenceIds: [],
    timing: dates,
    ...fields,
  };
}

function subject(
  scope: EvidenceScope,
  id: string,
  rules: CatalogRecord[],
  related: CatalogRecord[] = [],
): SubjectRecords {
  return {
    scope,
    subject: { id },
    entries: rules.map((record) => ({ kind: 'cultivation-rule', record })),
    related: new Map(
      [
        { id: 'accepted', status: 'accepted' },
        { id: 'rejected', status: 'rejected' },
        { id: 'superseded', status: 'superseded' },
        { id: 'context', geographicScope: { type: 'specified', geographicContextIds: ['place'] } },
        { id: 'place', name: 'Bordeaux' },
        ...related,
      ].map((record) => [record.id, record]),
    ),
  };
}

const frost = { type: 'frost-risk-passed', key: 'frost', guidance: 'After frost.' };
const seasonOf = (allOf: unknown[]) => ({
  type: 'conditional-season',
  season: 'early-summer',
  allOf,
});

const ids = (subjects: SubjectRecords[]) =>
  catalogWindows(subjects, 'r1').map(({ ruleId, scope }) => `${scope}:${ruleId}`);

describe('catalogWindows', () => {
  it('lists the variety, the crop and the broader crop, each with its scope', () => {
    expect(
      ids([
        subject('variety', 'cultivar', [rule('v')]),
        subject('crop', 'crop', [rule('c')]),
        subject('broader-crop', 'family', [rule('b')]),
      ]),
    ).toEqual(['variety:v', 'crop:c', 'broader-crop:b']);
  });

  it('shows the region, context and review as written', () => {
    expect(catalogWindows([subject('crop', 'crop', [rule('c')])], 'r1')[0]).toEqual({
      ruleId: 'c',
      action: 'establish_outdoors',
      timing: { kind: 'dates', start: { month: 4, day: 15 }, end: { month: 6, day: 16 } },
      regions: ['Bordeaux'],
      qualifications: [],
      scope: 'crop',
      subjectId: 'crop',
      subjectNames: {},
      reviewStatus: 'accepted',
      release: 'r1',
    });
  });

  it('leaves out harvest, timings relative to a frost and lone thresholds', () => {
    expect(
      ids([
        subject('crop', 'crop', [
          rule('harvest', { action: 'harvest' }),
          rule('relative', {
            timing: { type: 'relative-day-window', anchor: 'last_spring_frost' },
          }),
          rule('soil', { timing: { type: 'soil-temperature-threshold' } }),
          rule('month', { timing: { type: 'calendar-month-window' } }),
          rule('shown'),
        ]),
      ]),
    ).toEqual(['crop:shown']);
  });

  it('shows a conditional season for its own subject, not for a broader crop', () => {
    const season = seasonOf([frost]);
    expect(
      ids([
        subject('crop', 'crop', [rule('crop-season', { timing: season })]),
        subject('broader-crop', 'family', [rule('family-season', { timing: season })]),
      ]),
    ).toEqual(['crop:crop-season']);
  });

  it('ignores retired rules, rejected or superseded reviews and superseded rules', () => {
    expect(
      ids([
        subject('crop', 'crop', [
          rule('retired', { status: 'retired' }),
          rule('rejected', { reviewId: 'rejected' }),
          rule('superseded-review', { reviewId: 'superseded' }),
          rule('old'),
          rule('new', { supersedesRuleIds: ['old'] }),
          rule('unreviewed', { reviewId: 'missing' }),
        ]),
      ]),
    ).toEqual(['crop:new', 'crop:unreviewed']);
  });

  it('orders dated windows by start day, then conditional seasons', () => {
    const season = seasonOf([frost]);
    const at = (day: number, month: number) => ({ ...dates, start: { day, month } });
    expect(
      ids([
        subject('crop', 'crop', [
          rule('a-season', { timing: season }),
          rule('b-october', { timing: at(15, 10) }),
          rule('c-march', { timing: at(15, 3) }),
        ]),
      ]),
    ).toEqual(['crop:c-march', 'crop:b-october', 'crop:a-season']);
  });

  it('lets only a shown window supersede another', () => {
    const relative = { type: 'relative-day-window', anchor: 'last_spring_frost' };
    expect(
      ids([
        subject('crop', 'crop', [
          rule('calendar'),
          rule('relative', { timing: relative, supersedesRuleIds: ['calendar'] }),
        ]),
        subject('broader-crop', 'family', [
          rule('family'),
          rule('family-season', { timing: seasonOf([frost]), supersedesRuleIds: ['family'] }),
        ]),
      ]),
    ).toEqual(['crop:calendar', 'broader-crop:family']);
  });

  it.each([
    [
      'an observation',
      frost,
      { kind: 'observation', guidance: 'After frost.', transplantOnly: false },
    ],
    [
      'a transplant observation',
      { type: 'qualitative', key: 'harden', appliesTo: 'transplant', guidance: 'Harden off.' },
      { kind: 'observation', guidance: 'Harden off.', transplantOnly: true },
    ],
    [
      'a reliable air temperature',
      {
        type: 'air-temperature-threshold',
        operator: 'reliably-above',
        temperature: { unit: 'Cel', value: 12 },
      },
      { kind: 'air-temperature', reliablyAbove: 12 },
    ],
    [
      'a soil temperature at least',
      {
        type: 'soil-temperature-threshold',
        operator: 'at-least',
        temperature: { unit: 'Cel', value: 10 },
      },
      { kind: 'soil-temperature', atLeast: 10 },
    ],
    [
      'a soil temperature at most',
      {
        type: 'soil-temperature-threshold',
        operator: 'at-most',
        temperature: { unit: 'Cel', value: 25 },
      },
      { kind: 'soil-temperature', atMost: 25 },
    ],
    [
      'a soil temperature range',
      {
        type: 'soil-temperature-threshold',
        operator: 'between',
        temperatureRange: { unit: 'Cel', minimum: 10, maximum: 25 },
      },
      { kind: 'soil-temperature', atLeast: 10, atMost: 25 },
    ],
  ])('shows %s as written', (_, written, shown) => {
    const items = catalogWindows(
      [subject('crop', 'crop', [rule('season', { timing: seasonOf([written]) })])],
      'r1',
    );
    expect(items[0]?.timing).toEqual({
      kind: 'conditions',
      season: 'early-summer',
      conditions: [shown],
    });
  });

  it.each([
    ['an observation without guidance', { type: 'qualitative', key: 'site' }],
    ['a frost condition without guidance', { type: 'frost-risk-passed', key: 'frost' }],
    ['an unknown condition', { type: 'day-length', hours: 14 }],
    [
      'an air temperature without a value',
      { type: 'air-temperature-threshold', operator: 'reliably-above' },
    ],
    [
      'a soil temperature without a value',
      { type: 'soil-temperature-threshold', operator: 'at-least' },
    ],
    ['a soil range without bounds', { type: 'soil-temperature-threshold', operator: 'between' }],
    [
      'a soil temperature with an unknown operator',
      {
        type: 'soil-temperature-threshold',
        operator: 'near',
        temperature: { unit: 'Cel', value: 10 },
      },
    ],
  ])('leaves out a whole season with %s', (_, written) => {
    expect(
      ids([subject('crop', 'crop', [rule('season', { timing: seasonOf([frost, written]) })])]),
    ).toEqual([]);
  });

  it('leaves out a season without conditions and a calendar window without days', () => {
    expect(
      ids([
        subject('crop', 'crop', [
          rule('empty', { timing: seasonOf([]) }),
          rule('no-end', { timing: { type: 'calendar-date-window', start: { day: 1, month: 4 } } }),
        ]),
      ]),
    ).toEqual([]);
  });
});

describe('nextOccurrence', () => {
  it.each([
    ['later this year', [3, 15], [5, 16], '2027-01-19', '2027-03-15', '2027-05-16'],
    ['open now', [3, 15], [5, 16], '2027-04-20', '2027-03-15', '2027-05-16'],
    ['on its last day', [3, 15], [5, 16], '2027-05-16', '2027-03-15', '2027-05-16'],
    ['ended yesterday', [3, 15], [5, 16], '2027-05-17', '2028-03-15', '2028-05-16'],
    ['over the year end, to come', [10, 15], [3, 30], '2027-06-01', '2027-10-15', '2028-03-30'],
    ['over the year end, open', [10, 15], [3, 30], '2027-01-19', '2026-10-15', '2027-03-30'],
    ['to 29 February', [2, 1], [2, 29], '2027-01-19', '2027-02-01', '2027-02-28'],
    ['to 29 February in a leap year', [2, 1], [2, 29], '2028-02-29', '2028-02-01', '2028-02-29'],
    ['from 29 February', [2, 29], [4, 1], '2027-01-19', '2027-02-28', '2027-04-01'],
  ])('finds a window %s', (_, start, end, today, from, to) => {
    const monthDay = ([month = 0, day = 0]: number[]) => ({ month, day });
    expect(
      nextOccurrence({ start: monthDay(start), end: monthDay(end) }, today as LocalDate),
    ).toEqual({ start: from, end: to });
  });
});
