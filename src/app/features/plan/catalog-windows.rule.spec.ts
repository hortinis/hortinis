import { catalogWindows } from './catalog-windows.rule';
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
    const season = { type: 'conditional-season', season: 'early-summer', allOf: [] };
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
    const season = { type: 'conditional-season', season: 'early-summer', allOf: [] };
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
});
