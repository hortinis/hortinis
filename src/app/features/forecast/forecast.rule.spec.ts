import { type PlantingTargetDetails } from '../activity';
import { type ForecastEvaluation, type GardenForecast, type PrecautionTask } from '../forecast';
import { type PlantName } from '../planting';
import { type EvidenceItem, type FrostSensitivity, type SubjectFacts } from '../suggestion';
import {
  type CatalogRecord,
  evidenceItems,
  frostPredicates,
} from '../suggestion/catalog-evidence.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  activeWarnings,
  alertSummaries,
  classifyFrost,
  evaluateForecast,
  forecastExpired,
  gardenExample,
  precautionDue,
  precautionKey,
  precautionWarning,
  validateForecast,
} from './forecast.rule';

const today = '2026-05-05' as LocalDate;
const day = (value: string) => value as LocalDate;
const tomorrow = '2026-05-06' as LocalDate;
const garden = 'garden' as HortinisUuid;

function item(
  subjectId: string,
  frostSensitivity: FrostSensitivity,
  factId = subjectId,
): EvidenceItem {
  return {
    scope: 'crop',
    subjectId,
    subjectNames: { en: subjectId },
    factId,
    predicate: 'frost_sensitivity',
    steps: [],
    frostSensitivity,
    context: {},
    qualifications: [],
    release: 'r1',
  };
}

const catalog = (subjectId: string): PlantName => ({
  source: 'catalog',
  subjectId,
  release: 'r1',
  names: { en: subjectId },
});
const own: PlantName = { source: 'own', name: 'Lemon thyme' };

const facts: SubjectFacts = {
  release: 'r1',
  items: new Map([
    ['courgette', [item('courgette', 'sensitive')]],
    ['squash', [item('squash', 'hardy')]],
    ['rouge-vif', [item('rouge-vif', 'sensitive')]],
    ['cucumber', [item('cucumber', 'sensitive')]],
    ['leek', [item('leek', 'hardy')]],
    ['mystery', [item('mystery', 'unknown')]],
    ['tolerant', [item('tolerant', 'tolerant')]],
    ['unknown-variety', [item('unknown-variety', 'unknown')]],
    [
      'conflict',
      [item('conflict', 'hardy', 'conflict_a'), item('conflict', 'sensitive', 'conflict_b')],
    ],
  ]),
  broader: new Map([
    ['mini-cucumber', 'cucumber'],
    ['mini-mystery', 'mystery'],
  ]),
};

function target(
  id: string,
  crop: PlantName,
  variety?: PlantName,
  spaceId = 'east',
): PlantingTargetDetails {
  return {
    kind: 'planting',
    plantingId: id as HortinisUuid,
    spaceId: spaceId as HortinisUuid,
    spaceName: spaceId,
    crop,
    ...(variety ? { variety } : {}),
  };
}

describe('forecast rules', () => {
  describe('validateForecast', () => {
    it.each([
      ['today', { date: today, low: 1, high: 5 }, []],
      ['today + 7', { date: day('2026-05-12'), low: 1, high: 5 }, []],
      ['equal bounds', { date: today, low: 3, high: 3 }, []],
      ['decimals and negatives', { date: today, low: -0.5, high: 0.5 }, []],
      ['today + 8', { date: day('2026-05-13'), low: 1, high: 5 }, ['date-out-of-range']],
      ['yesterday', { date: day('2026-05-04'), low: 1, high: 5 }, ['date-out-of-range']],
      ['no date', { low: 1, high: 5 }, ['date-out-of-range']],
      ['no low', { date: today, high: 5 }, ['low-missing']],
      ['a null high', { date: today, low: 1, high: null }, ['high-missing']],
      ['a NaN low', { date: today, low: Number.NaN, high: 5 }, ['low-missing']],
      ['an infinite high', { date: today, low: 1, high: Infinity }, ['high-missing']],
      ['inverted bounds', { date: today, low: 5, high: 1 }, ['high-below-low']],
      ['everything missing', {}, ['date-out-of-range', 'low-missing', 'high-missing']],
    ])('checks %s', (_, input, errors) => {
      expect(validateForecast(input, today)).toEqual(errors);
    });
  });

  describe('activeWarnings', () => {
    it.each([
      [0.1, 20, []],
      [0, 20, ['frost']],
      [-2, 20, ['frost']],
      [10, 31.9, []],
      [10, 32, ['heat']],
      [10, 35, ['heat']],
      [0, 32, ['frost', 'heat']],
      [4, 15, []],
    ])('low %s and high %s give %j', (low, high, warnings) => {
      expect(activeWarnings(low, high)).toEqual(warnings);
    });
  });

  describe('precautionDue', () => {
    it.each([
      ['frost tomorrow', 'frost', '2026-05-06', '2026-05-05'],
      ['frost today', 'frost', '2026-05-05', '2026-05-05'],
      ['frost in three days', 'frost', '2026-05-08', '2026-05-07'],
      ['frost on day 7', 'frost', '2026-05-12', '2026-05-11'],
      ['heat tomorrow', 'heat', '2026-05-06', '2026-05-06'],
      ['heat today', 'heat', '2026-05-05', '2026-05-05'],
      ['heat on day 7', 'heat', '2026-05-12', '2026-05-12'],
    ] as const)('dates %s', (_, warning, date, due) => {
      expect(precautionDue(warning, day(date), today)).toBe(due);
    });
  });

  it.each([
    ['2026-05-05', false],
    ['2026-05-06', false],
    ['2026-05-04', true],
  ])('expires a forecast for %s: %s', (date, expired) => {
    expect(forecastExpired(day(date), today)).toBe(expired);
  });

  describe('classifyFrost', () => {
    it.each([
      [
        'variety sensitive over crop hardy',
        catalog('squash'),
        catalog('rouge-vif'),
        'sensitive',
        'variety',
        'rouge-vif',
      ],
      ['crop sensitive', catalog('courgette'), undefined, 'sensitive', 'crop', 'courgette'],
      [
        'broader crop sensitive',
        catalog('mini-cucumber'),
        undefined,
        'sensitive',
        'broader-crop',
        'cucumber',
      ],
      ['hardy', catalog('leek'), undefined, 'hardy', 'crop', 'leek'],
      [
        'variety unknown, crop sensitive',
        catalog('courgette'),
        catalog('unknown-variety'),
        'sensitive',
        'crop',
        'courgette',
      ],
      [
        'variety with no fact, crop hardy',
        catalog('leek'),
        catalog('absent'),
        'hardy',
        'crop',
        'leek',
      ],
    ])('classes %s', (_, crop, variety, kind, scope, subjectId) => {
      const frost = classifyFrost({ crop, ...(variety ? { variety } : {}) }, facts);

      expect(frost.kind).toBe(kind);
      expect(frost.kind !== 'not-known' && frost.evidence).toMatchObject({ scope, subjectId });
    });

    it.each([
      ['on the crop', { crop: catalog('conflict') }, 'crop'],
      [
        'on the variety, over a hardy crop',
        { crop: catalog('leek'), variety: catalog('conflict') },
        'variety',
      ],
    ])('lets sensitive win over hardy at the same level %s', (_, planting, scope) => {
      expect(classifyFrost(planting, facts)).toMatchObject({
        kind: 'sensitive',
        evidence: { scope, factId: 'conflict_b' },
      });
    });

    it.each([
      ['unknown', { crop: catalog('mystery') }, facts, 'no-value'],
      ['unknown on the broader crop', { crop: catalog('mini-mystery') }, facts, 'no-value'],
      ['tolerant', { crop: catalog('tolerant') }, facts, 'no-value'],
      ['no fact', { crop: catalog('tomato') }, facts, 'no-value'],
      ['a missing subject', { crop: catalog('removed') }, facts, 'no-value'],
      ['a crop named by the gardener', { crop: own }, facts, 'own-crop'],
      ['an own crop with no catalog', { crop: own }, null, 'own-crop'],
      ['no catalog', { crop: catalog('courgette') }, null, 'no-catalog'],
    ])('does not know %s', (_, planting, from, reason) => {
      expect(classifyFrost(planting, from)).toEqual({ kind: 'not-known', reason });
    });

    it('ignores a fact whose content review is rejected or superseded', () => {
      const fact = (id: string, subject: string, value: string, reviewId: string) => ({
        kind: 'plant-fact',
        record: {
          id,
          status: 'active',
          subject: { id: subject },
          predicate: 'frost_sensitivity',
          value,
          reviewId,
        } as CatalogRecord,
      });
      const related = new Map<string, CatalogRecord>([
        ['accepted', { id: 'accepted', status: 'accepted' }],
        ['rejected', { id: 'rejected', status: 'rejected' }],
        ['superseded', { id: 'superseded', status: 'superseded' }],
      ]);
      const shown = (subject: string, entries: ReturnType<typeof fact>[]) =>
        evidenceItems(
          [{ scope: 'crop', subject: { id: subject }, entries, related }],
          'r1',
          frostPredicates,
        );
      const reviewed: SubjectFacts = {
        release: 'r1',
        items: new Map([
          ['variety', shown('variety', [fact('variety_frost', 'variety', 'hardy', 'rejected')])],
          ['crop', shown('crop', [fact('crop_frost', 'crop', 'hardy', 'superseded')])],
          ['other', shown('other', [fact('other_frost', 'other', 'sensitive', 'accepted')])],
        ]),
        broader: new Map([['crop', 'other']]),
      };

      const frost = classifyFrost({ crop: catalog('crop'), variety: catalog('variety') }, reviewed);

      expect(frost).toMatchObject({
        kind: 'sensitive',
        evidence: { scope: 'broader-crop', factId: 'other_frost' },
      });
    });
  });

  describe('precautionKey', () => {
    const key = precautionKey(garden, 'a' as HortinisUuid, 'frost', day('2026-05-06'));

    it('is equal for a retry', () => {
      expect(precautionKey(garden, 'a' as HortinisUuid, 'frost', day('2026-05-06'))).toBe(key);
    });

    it.each([
      ['planting', precautionKey(garden, 'b' as HortinisUuid, 'frost', day('2026-05-06'))],
      ['warning', precautionKey(garden, 'a' as HortinisUuid, 'heat', day('2026-05-06'))],
      ['date', precautionKey(garden, 'a' as HortinisUuid, 'frost', day('2026-05-07'))],
      [
        'garden',
        precautionKey('other' as HortinisUuid, 'a' as HortinisUuid, 'frost', day('2026-05-06')),
      ],
    ])('differs by %s', (_, other) => {
      expect(other).not.toBe(key);
    });
  });

  describe('precautionWarning', () => {
    it.each(['frost', 'heat'] as const)('reads %s from the key', (warning) => {
      const id = precautionKey(garden, 'a' as HortinisUuid, warning, day('2026-05-06'));
      expect(precautionWarning(id)).toBe(warning);
    });
  });

  describe('evaluateForecast', () => {
    const courgette = target('courgette-1', catalog('courgette'));
    const leek = target('leek-1', catalog('leek'));
    const tomato = target('tomato-1', catalog('tomato'), undefined, 'patio');
    const thyme = target('thyme-1', own, undefined, 'herbs');
    const plantings = [courgette, leek, tomato, thyme];
    const forecast = (date: string, low: number, high: number) => ({
      gardenId: garden,
      date: day(date),
      low,
      high,
      enteredOn: today,
      source: 'gardener' as const,
    });
    const task = (
      plantingId: string,
      warning: 'frost' | 'heat',
      date: string,
      done = false,
    ): PrecautionTask => ({
      id: `${plantingId}:${warning}:${date}`,
      plantingId: plantingId as HortinisUuid,
      warning,
      date: day(date),
      taskId: `task-${plantingId}-${warning}-${date}` as HortinisUuid,
      due: day(date),
      done,
    });
    const evaluate = (input: Partial<GardenForecast>, from: SubjectFacts | null = facts) =>
      evaluateForecast({ plantings, precautions: [], ...input }, from, today);
    const current = (evaluation: ForecastEvaluation) => {
      if (evaluation.status !== 'current') {
        throw new Error(`Expected a current forecast, got ${evaluation.status}.`);
      }
      return evaluation;
    };

    it('has no forecast', () => {
      expect(evaluate({})).toEqual({ status: 'no-forecast' });
    });

    it('expires a forecast dated yesterday and offers no alerts', () => {
      const expired = forecast('2026-05-04', -1, 12);

      expect(evaluate({ forecast: expired })).toEqual({ status: 'expired', forecast: expired });
    });

    it('lists frost plantings by class, with hardy ones apart', () => {
      const {
        alerts,
        plantings: count,
        catalog: release,
      } = current(evaluate({ forecast: forecast('2026-05-06', -2, 13) }));

      expect(count).toBe(4);
      expect(release).toEqual({ release: 'r1' });
      expect(alerts).toHaveLength(1);
      const [frost] = alerts;
      expect(frost).toMatchObject({ warning: 'frost', threshold: 0, due: '2026-05-05' });
      expect(frost?.rows.map((row) => [row.target.plantingId, row.frost?.kind])).toEqual([
        ['courgette-1', 'sensitive'],
        ['tomato-1', 'not-known'],
        ['thyme-1', 'not-known'],
      ]);
      expect(frost?.hardy.map(({ target: { plantingId } }) => plantingId)).toEqual(['leek-1']);
    });

    it('lists every planting for heat, with no catalog evidence', () => {
      const [heat] = current(evaluate({ forecast: forecast('2026-05-08', 17, 33) })).alerts;

      expect(heat).toMatchObject({ warning: 'heat', threshold: 32, due: '2026-05-08', hardy: [] });
      expect(heat?.rows.map((row) => row.target.plantingId)).toEqual(
        plantings.map((p) => p.plantingId),
      );
      expect(heat?.rows.every((row) => row.frost === undefined)).toBe(true);
    });

    it('gives both alerts at exactly 0 and 32', () => {
      const evaluation = current(evaluate({ forecast: forecast('2026-05-07', 0, 32) }));

      expect(evaluation.alerts.map(({ warning }) => warning)).toEqual(['frost', 'heat']);
    });

    it('keeps a forecast for today and day 7 current, with their due dates', () => {
      expect(current(evaluate({ forecast: forecast('2026-05-05', 0, 32) })).alerts).toMatchObject([
        { warning: 'frost', due: '2026-05-05' },
        { warning: 'heat', due: '2026-05-05' },
      ]);
      expect(current(evaluate({ forecast: forecast('2026-05-12', 0, 32) })).alerts).toMatchObject([
        { warning: 'frost', due: '2026-05-11' },
        { warning: 'heat', due: '2026-05-12' },
      ]);
    });

    it('gives no alert between the thresholds', () => {
      expect(current(evaluate({ forecast: forecast('2026-05-06', 4, 15) })).alerts).toEqual([]);
    });

    it('lists every planting as not known with no catalog', () => {
      const evaluation = current(evaluate({ forecast: forecast('2026-05-06', -2, 13) }, null));

      expect(evaluation.catalog).toBeNull();
      expect(evaluation.alerts[0]?.rows.map((row) => row.frost)).toEqual([
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'own-crop' },
      ]);
    });

    it('tells no plantings from no match', () => {
      const none = current(evaluate({ forecast: forecast('2026-05-06', -2, 13), plantings: [] }));
      const hardyOnly = current(
        evaluate({ forecast: forecast('2026-05-06', -2, 13), plantings: [leek] }),
      );

      expect(none).toMatchObject({ plantings: 0, alerts: [{ rows: [], hardy: [] }] });
      expect(hardyOnly).toMatchObject({ plantings: 1, alerts: [{ rows: [] }] });
      expect(hardyOnly.alerts[0]?.hardy).toHaveLength(1);
    });

    it('marks added tasks, open or done, and open tasks from another forecast date', () => {
      const evaluation = current(
        evaluate({
          forecast: forecast('2026-05-07', -1, 12),
          precautions: [
            task('courgette-1', 'frost', '2026-05-07', true),
            task('tomato-1', 'frost', '2026-05-06'),
            task('thyme-1', 'frost', '2026-05-06', true),
            task('thyme-1', 'heat', '2026-05-07'),
          ],
        }),
      );
      const rows = evaluation.alerts[0]?.rows ?? [];

      expect(rows[0]).toMatchObject({
        added: {
          taskId: 'task-courgette-1-frost-2026-05-07',
          precautionId: 'courgette-1:frost:2026-05-07',
          due: '2026-05-07',
          done: true,
        },
        earlierOpen: false,
      });
      expect(rows[1]).toMatchObject({ earlierOpen: true });
      expect(rows[1]?.added).toBeUndefined();
      expect(rows[2]).toMatchObject({ earlierOpen: false });
      expect(rows[2]?.added).toBeUndefined();
    });
  });

  it('keeps a hardy planting listed and counted once its task for this date was added', () => {
    const leek = target('leek-1', catalog('leek'));
    const evaluation = evaluateForecast(
      {
        forecast: {
          gardenId: garden,
          date: tomorrow,
          low: -2,
          high: 13,
          enteredOn: today,
          source: 'gardener',
        },
        plantings: [leek, target('garlic-1', catalog('leek'))],
        precautions: [
          {
            id: 'leek-key',
            plantingId: 'leek-1' as HortinisUuid,
            warning: 'frost',
            date: tomorrow,
            taskId: 'leek-task' as HortinisUuid,
            due: today,
            done: false,
          },
        ],
      },
      facts,
      today,
    );
    const frost = evaluation.status === 'current' ? evaluation.alerts[0] : undefined;

    expect(frost?.rows).toMatchObject([
      {
        target: { plantingId: 'leek-1' },
        frost: { kind: 'hardy' },
        added: { taskId: 'leek-task', precautionId: 'leek-key', due: today, done: false },
      },
    ]);
    expect(frost?.hardy.map(({ target: { plantingId } }) => plantingId)).toEqual(['garlic-1']);
    expect(alertSummaries(evaluation)).toEqual([
      { warning: 'frost', listed: 1, added: 1, allAdded: true },
    ]);
  });

  it('makes an example frost for tomorrow that is never the gardener’s', () => {
    expect(gardenExample(garden, today)).toEqual({
      gardenId: garden,
      date: '2026-05-06',
      low: -2,
      high: 14,
      enteredOn: today,
      source: 'example',
    });
  });

  describe('alertSummaries', () => {
    const row = (added?: boolean, done = false) => ({
      target: target('p', catalog('courgette')),
      earlierOpen: false,
      ...(added
        ? { added: { taskId: 't' as HortinisUuid, precautionId: 'k', due: today, done } }
        : {}),
    });
    const evaluation = (frostRows: ReturnType<typeof row>[], heatRows = frostRows) =>
      ({
        status: 'current',
        forecast: gardenExample(garden, today),
        plantings: 3,
        catalog: null,
        alerts: [
          { warning: 'frost', threshold: 0, due: today, rows: frostRows, hardy: [] },
          { warning: 'heat', threshold: 32, due: today, rows: heatRows, hardy: [] },
        ],
      }) as ForecastEvaluation;

    it.each([
      ['none added', [row(), row()], 0, false],
      ['some added', [row(true), row()], 1, false],
      ['all added', [row(true), row(true)], 2, true],
      ['done tasks counted as added', [row(true, true), row(true)], 2, true],
      ['nothing listed', [], 0, false],
    ])('counts %s', (_, rows, added, allAdded) => {
      expect(alertSummaries(evaluation(rows))[0]).toEqual({
        warning: 'frost',
        listed: rows.length,
        added,
        allAdded,
      });
    });

    it('counts each alert', () => {
      expect(alertSummaries(evaluation([row(true)], [row(), row(), row()]))).toEqual([
        { warning: 'frost', listed: 1, added: 1, allAdded: true },
        { warning: 'heat', listed: 3, added: 0, allAdded: false },
      ]);
    });

    it('has no summary without a current forecast', () => {
      expect(alertSummaries({ status: 'no-forecast' })).toEqual([]);
    });
  });
});
