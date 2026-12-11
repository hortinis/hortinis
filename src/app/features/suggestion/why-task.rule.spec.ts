import { type LocalDate } from '../../utils/local-date.rule';
import { type CatalogEvidence, type EvidenceCopy } from '../suggestion';
import { type PlantName } from '../planting';
import { type Forecast, type PrecautionCopy } from '../forecast';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  catalogChanged,
  forecastReplaced,
  plantingChanged,
  precautionCatalogChanged,
  releaseOf,
} from './why-task.rule';

const carrot: PlantName = { source: 'catalog', subjectId: 'carrot', release: 'r1', names: {} };
const touchon: PlantName = { source: 'catalog', subjectId: 'touchon', release: 'r1', names: {} };
const nantaise: PlantName = { source: 'catalog', subjectId: 'nantaise', release: 'r1', names: {} };

const evidence = (release: string): CatalogEvidence => ({
  status: 'evidence',
  release,
  items: [],
});

function copy(catalog: CatalogEvidence): EvidenceCopy {
  return {
    observation: { check: 'watering', observation: 'dry', date: '2026-06-16' as LocalDate },
    planting: { crop: carrot, variety: touchon },
    catalog,
    savedOn: '2026-06-16' as LocalDate,
  };
}

describe('why this task rules', () => {
  it.each([
    [evidence('r1'), 'r1'],
    [{ status: 'no-guidance', release: 'r2' } as const, 'r2'],
    [{ status: 'no-catalog' } as const, undefined],
    [{ status: 'own-crop' } as const, undefined],
  ])('reads the release of %o', (catalog, release) => {
    expect(releaseOf(catalog)).toBe(release);
  });

  it.each([
    ['the same release', evidence('r1'), evidence('r1'), false],
    ['a replaced release', evidence('r1'), evidence('r2'), true],
    [
      'guidance gone in the same release',
      evidence('r1'),
      { status: 'no-guidance', release: 'r1' },
      false,
    ],
    ['a catalog installed since', { status: 'no-catalog' }, evidence('r1'), true],
    ['the catalog removed since', evidence('r1'), { status: 'no-catalog' }, true],
    ['an own crop, always', { status: 'own-crop' }, { status: 'own-crop' }, false],
    ['a live read still pending', evidence('r1'), undefined, false],
  ] as const)('%s: changed is %s', (_, saved, live, changed) => {
    expect(catalogChanged(copy(saved), live)).toBe(changed);
  });

  it.each([
    ['nothing changed', evidence('r1'), { crop: carrot, variety: touchon }, false, false],
    [
      'the crop changed',
      evidence('r1'),
      { crop: { source: 'own', name: 'Beet' } as const },
      true,
      false,
    ],
    [
      'the variety changed in the same release',
      evidence('r1'),
      { crop: carrot, variety: nantaise },
      true,
      false,
    ],
    ['the release changed', evidence('r2'), { crop: carrot, variety: touchon }, false, true],
  ] as const)('%s', (_, live, current, planting, catalog) => {
    const saved = copy(evidence('r1'));
    expect(plantingChanged(saved, current)).toBe(planting);
    expect(catalogChanged(saved, live)).toBe(catalog);
  });
});

describe('why a forecast task rules', () => {
  const day = (value: string) => value as LocalDate;
  const precaution = (warning: 'frost' | 'heat', release?: string): PrecautionCopy => ({
    warning,
    threshold: warning === 'frost' ? 0 : 32,
    due: day('2026-05-05'),
    forecast: { date: day('2026-05-06'), low: -2, high: 13, enteredOn: day('2026-05-05') },
    planting: { crop: carrot },
    ...(release ? { release } : {}),
    savedOn: day('2026-05-05'),
  });
  const forecast = (change: Partial<Forecast> = {}): Forecast => ({
    gardenId: 'garden' as HortinisUuid,
    date: day('2026-05-06'),
    low: -2,
    high: 13,
    enteredOn: day('2026-05-05'),
    source: 'gardener',
    ...change,
  });

  it.each([
    ['still read', undefined, false],
    ['the same forecast', forecast(), false],
    ['another day', forecast({ date: day('2026-05-07') }), true],
    ['another low', forecast({ low: -1 }), true],
    ['another high', forecast({ high: 14 }), true],
    ['the same values entered again later', forecast({ enteredOn: day('2026-05-06') }), true],
  ])('tells a replaced forecast: %s', (_, current, replaced) => {
    expect(forecastReplaced(precaution('frost'), current)).toBe(replaced);
  });

  it.each([
    ['the same release', precaution('frost', 'r1'), 'r1', false],
    ['another release', precaution('frost', 'r1'), 'r2', true],
    ['the catalog removed', precaution('frost', 'r1'), null, true],
    ['a catalog installed since', precaution('frost'), 'r1', true],
    ['still no catalog', precaution('frost'), null, false],
    ['still read', precaution('frost', 'r1'), undefined, false],
    ['a heat task', precaution('heat'), 'r2', false],
  ] as const)('tells a changed catalog: %s', (_, copy, active, changed) => {
    expect(precautionCatalogChanged(copy, active)).toBe(changed);
  });
});
