import { type LocalDate } from '../../utils/local-date.rule';
import { type CatalogEvidence, type EvidenceCopy } from '../suggestion';
import { type PlantName } from '../planting';
import { catalogChanged, plantingChanged, releaseOf } from './why-task.rule';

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
