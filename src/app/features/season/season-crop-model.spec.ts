import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import {
  modelRow,
  parsePositive,
  rowModel,
  sameRow,
  type SeasonCropModel,
} from './season-crop-model';

const day = (value: string) => value as LocalDate;
const bed: Space = {
  id: generateUuidV7(),
  gardenId: generateUuidV7(),
  name: 'Bed',
  rectangle: { x: 0, y: 0, width: 6, length: 1.2 },
};
const full: SeasonRow = {
  id: generateUuidV7(),
  crop: { source: 'catalog', subjectId: 'carrot', release: '1', names: { en: 'Carrot' } },
  variety: { source: 'own', name: 'Touchon' },
  spaceId: bed.id,
  start: 'sown',
  dates: { start: day('2027-03-15'), end: day('2027-03-28') },
  repeat: { count: 4, weeksApart: 3 },
  entry: { kind: 'harvest', kilograms: 2.5 },
  spacing: { source: 'own', withinRow: 5, betweenRows: 20 },
};

describe('season crop model', () => {
  const save = (change: Partial<SeasonCropModel>, row = full, spaces = [bed]) =>
    modelRow({ ...rowModel(row, spaces, 'en'), ...change }, row, spaces, 'en');

  it.each<Partial<SeasonRow>>([
    {},
    { entry: { kind: 'count', amount: 1200 } },
    { entry: { kind: 'area', squareMetres: 1.23456 } },
    { entry: { kind: 'whole-space' }, repeat: undefined, dates: 'no-date' },
  ])('gives back the row it was filled in from: %o', (fields) => {
    const row = JSON.parse(JSON.stringify({ ...full, ...fields })) as SeasonRow;
    for (const language of ['en', 'fr'] as const) {
      expect(modelRow(rowModel(row, [bed], language), row, [bed], language)).toEqual(row);
    }
  });

  it('keeps the saved value of a field with an error and saves the others', () => {
    expect(save({ harvest: 'lots', start: 'planted' })).toEqual({ ...full, start: 'planted' });
    expect(save({ windowEnd: day('2027-03-01'), start: 'planted' }).dates).toEqual(full.dates);
    expect(save({ names: { cropText: ' ', crop: null, varietyText: '', variety: null } })).toEqual(
      full,
    );
  });

  it('gives the crop before the edit when the name is erased', () => {
    const erased = { cropText: '', crop: null, varietyText: '', variety: null };
    const partial: SeasonRow = { ...full, crop: { source: 'own', name: 'C' } };
    const { crop, variety } = full;
    expect(save({ names: erased, before: { crop, variety } }, partial)).toEqual(full);
    const blank = { crop: { source: 'own', name: '' } } as const;
    expect(save({ names: erased, before: blank }, partial).crop).toEqual(blank.crop);
  });

  it('needs both dates, and dates to repeat', () => {
    expect(save({ windowEnd: null })).not.toHaveProperty('dates');
    expect(save({ windowEnd: null })).not.toHaveProperty('repeat');
    expect(save({ noDate: true })).toMatchObject({ dates: 'no-date' });
    expect(save({ noDate: true })).not.toHaveProperty('repeat');
  });

  it('drops a space the garden no longer has and an emptied amount', () => {
    expect(save({}, full, [])).not.toHaveProperty('spaceId');
    expect(save({ harvest: '' })).not.toHaveProperty('entry');
    // Each kind keeps its own text, so the harvest is not an area.
    expect(save({ kind: 'area' })).not.toHaveProperty('entry');
    expect(save({ kind: 'area', area: '2,5' }).entry).toEqual({ kind: 'area', squareMetres: 2.5 });
  });

  it('trims the gardener’s own names', () => {
    const names = { cropText: ' Bean ', crop: null, varietyText: ' ', variety: null };
    expect(save({ names })).toMatchObject({ crop: { source: 'own', name: 'Bean' } });
    expect(save({ names })).not.toHaveProperty('variety');
  });

  it('reads numbers above 0 and compares rows by value', () => {
    expect(['', '0', '0.0', '1,5', 'x'].map(parsePositive)).toEqual([
      null,
      undefined,
      undefined,
      1.5,
      undefined,
    ]);
    const { id, crop, ...rest } = full;
    expect(sameRow(full, { ...rest, crop, id })).toBe(true);
    expect(sameRow(full, { ...full, start: 'planted' })).toBe(false);
  });

  it('waits for Sow or Plant', () => {
    const undecided = { ...full };
    delete undecided.start;
    expect(rowModel(undecided, [bed], 'en').start).toBeNull();
    expect(save({}, undecided)).toEqual(undecided);
    expect(save({ start: 'planted' }, undecided)).toEqual({ ...undecided, start: 'planted' });
  });

  it('makes a filled value the gardener changes theirs', () => {
    const filled: SeasonRow = {
      ...full,
      entry: { kind: 'area', squareMetres: 1.2 },
      filled: { start: { factId: 'spacing' }, entry: { free: 1.2, sharedBy: 1 } },
    };
    expect(save({}, filled)).toEqual(filled);
    expect(save({ area: '2' }, filled).filled).toEqual({ start: { factId: 'spacing' } });
    // A field with an error keeps the saved value, and so its reason.
    expect(save({ area: 'lots' }, filled)).toEqual(filled);
  });

  it('drops why a repeat did not fit once its dates, method or numbers change', () => {
    const left: SeasonRow = { ...full, left: { repeat: 'too-short' } };
    expect(save({ harvest: '3' }, left).left).toEqual({ repeat: 'too-short' });
    for (const change of [
      { windowEnd: day('2027-05-28') },
      { start: 'planted' as const },
      { repeatCount: 2 },
    ]) {
      expect(save(change, left)).not.toHaveProperty('left');
    }
    // No dates give a crop a picking period.
    const without: SeasonRow = { ...full, left: { repeat: 'no-picking-period' } };
    expect(save({ windowEnd: day('2027-05-28') }, without).left).toEqual(without.left);
  });

  it('keeps “my own seedlings” unless the crop is sown', () => {
    const planted: SeasonRow = { ...full, start: 'planted', seedlings: true };
    expect(save({ harvest: '3' }, planted).seedlings).toBe(true);
    expect(save({ start: 'sown' }, planted)).not.toHaveProperty('seedlings');
  });

  it('gives the reasons back once a name typed over is there again', () => {
    const filled: SeasonRow = {
      ...full,
      entry: { kind: 'area', squareMetres: 1.2 },
      filled: { start: { factId: 'spacing' }, entry: { free: 1.2, sharedBy: 1 } },
      left: { space: 'none-fits' },
    };
    delete filled.variety;
    delete filled.spaceId;
    const { names } = rowModel(filled, [bed], 'en');
    /** Each step opens the crop again from what was saved. */
    const type = (row: SeasonRow, change: Partial<SeasonCropModel['names']>) =>
      save({ names: { ...rowModel(row, [bed], 'en').names, ...change } }, row);

    const letter = type(filled, { varietyText: 'T' });
    expect(letter).toMatchObject({
      variety: { source: 'own', name: 'T' },
      reasonsFor: { crop: full.crop },
    });
    expect(type(letter, { varietyText: '' })).toEqual(filled);

    const half = type(type(filled, { cropText: 'Carro', crop: null }), { cropText: 'Car' });
    expect(half.crop).toEqual({ source: 'own', name: 'Car' });
    expect(type(half, names)).toEqual(filled);
    expect(type(save({ area: '2' }, half), names)).toEqual({
      ...filled,
      entry: { kind: 'area', squareMetres: 2 },
      filled: { start: { factId: 'spacing' } },
    });
  });
});
