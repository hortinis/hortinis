import { type LocalDate } from '../../utils/local-date.rule';
import { type CatalogEvidence, type EvidenceCopy } from '../suggestion';
import { catalogChanged, releaseOf } from './why-task.rule';

const evidence = (release: string): CatalogEvidence => ({
  status: 'evidence',
  release,
  items: [],
});

function copy(catalog: CatalogEvidence): EvidenceCopy {
  return {
    observation: { check: 'watering', observation: 'dry', date: '2026-06-16' as LocalDate },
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
});
