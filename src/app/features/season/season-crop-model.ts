import { type SchemaPathTree, validate } from '@angular/forms/signals';
import { type AppLanguage, type Language } from '../../localization/app-language';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { parseMetres } from '../plan/metres.rule';
import { type PlantingStart, type PlantName } from '../planting';
import { plantNameText } from '../planting/crop-search.rule';
import { parseAmount } from '../planting/planting-form/amount.rule';
import { type CropNames } from '../planting/planting-form/crop-fields';
import { type SeasonEntry, type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { keepReasons, sameValue, spaceArea, startingRepeat } from './season-draft.rule';

/** The value the gardener enters; each keeps its own text while the crop is open. */
export type EntryKind = 'count' | 'area' | 'harvest';

/** What a crop of the season draft edits. */
export interface SeasonCropModel {
  names: CropNames;
  /** The crop and variety before the name was edited, which an erased name goes back to. */
  before: Pick<SeasonRow, 'crop' | 'variety'>;
  spaceId: string;
  /** `null` until Sow or Plant is chosen. */
  start: PlantingStart | null;
  windowStart: LocalDate | null;
  windowEnd: LocalDate | null;
  noDate: boolean;
  repeat: boolean;
  repeatCount: number;
  weeksApart: number;
  kind: EntryKind;
  count: string;
  area: string;
  harvest: string;
  /** The area is the whole space, whatever its size. */
  whole: boolean;
  /** "I grow my own seedlings", for a planted crop. */
  seedlings: boolean;
}

/**
 * A number above 0 as typed, with a decimal point or comma: `null` when empty, `undefined` when
 * it is not one.
 */
export function parsePositive(text: string): number | null | undefined {
  const value = parseMetres(text);
  return value === 0 ? undefined : value;
}

export function rowModel(
  row: SeasonRow,
  spaces: readonly Space[],
  language: Language,
): SeasonCropModel {
  const { crop, variety, entry, dates, repeat } = row;
  const window = dates === 'no-date' ? undefined : dates;
  const space = spaces.find(({ id }) => id === row.spaceId);
  const squareMetres =
    entry?.kind === 'area'
      ? entry.squareMetres
      : entry?.kind === 'whole-space'
        ? spaceArea(space)
        : undefined;
  return {
    before: { crop, ...(variety ? { variety } : {}) },
    names: {
      cropText: plantNameText(crop, language).text,
      crop: crop.source === 'catalog' ? crop : null,
      varietyText: variety ? plantNameText(variety, language).text : '',
      variety: variety?.source === 'catalog' ? variety : null,
    },
    spaceId: space?.id ?? '',
    start: row.start ?? null,
    windowStart: window?.start ?? null,
    windowEnd: window?.end ?? null,
    noDate: dates === 'no-date',
    repeat: !!repeat,
    repeatCount: repeat?.count ?? startingRepeat.count,
    weeksApart: repeat?.weeksApart ?? startingRepeat.weeksApart,
    kind: entry?.kind === 'whole-space' ? 'area' : (entry?.kind ?? 'count'),
    count: entry?.kind === 'count' ? String(entry.amount) : '',
    area: squareMetres === undefined ? '' : decimalText(squareMetres, language),
    harvest: entry?.kind === 'harvest' ? decimalText(entry.kilograms, language) : '',
    whole: entry?.kind === 'whole-space',
    seedlings: !!row.seedlings,
  };
}

/** A number as typed, with every decimal it has, so showing it never changes it. */
function decimalText(value: number, language: Language): string {
  return new Intl.NumberFormat(language, {
    maximumFractionDigits: 20,
    useGrouping: false,
  }).format(value);
}

/**
 * The row to save for a form. A field with an error keeps what `saved` has, so the others are
 * saved all the same, and a space the garden no longer has is dropped. An erased name gives the
 * crop before the edit, never a part of what was typed: a crop without a name if it was new. A
 * value the gardener changed loses the reasons Hortinis had for it.
 */
export function modelRow(
  model: SeasonCropModel,
  saved: SeasonRow,
  spaces: readonly Space[],
  language: Language,
): SeasonRow {
  const { names, before, windowStart: start, windowEnd: end } = model;
  const blank = !names.crop && !names.cropText.trim();
  const crop: PlantName = blank ? before.crop : (names.crop ?? own(names.cropText));
  const variety = blank
    ? before.variety
    : (names.variety ?? (names.varietyText.trim() ? own(names.varietyText) : undefined));
  const dates = model.noDate
    ? 'no-date'
    : start && end
      ? end < start
        ? saved.dates
        : { start, end }
      : undefined;
  const entry = modelEntry(model, saved, language);
  const row: SeasonRow = {
    id: saved.id,
    crop,
    ...(variety ? { variety } : {}),
    ...(spaces.some(({ id }) => id === model.spaceId)
      ? { spaceId: model.spaceId as HortinisUuid }
      : {}),
    ...(model.start ? { start: model.start } : {}),
    ...(dates ? { dates } : {}),
    ...(model.repeat && dates && dates !== 'no-date'
      ? { repeat: { count: model.repeatCount, weeksApart: model.weeksApart } }
      : {}),
    ...(entry ? { entry } : {}),
    ...(saved.spacing ? { spacing: saved.spacing } : {}),
    ...(model.seedlings && model.start !== 'sown' ? { seedlings: true } : {}),
  };
  return keepReasons(row, withoutStaleRepeat(row, saved));
}

/** Whether a repeat fits depends on its dates and method, so an edit of either ends that reason. */
function withoutStaleRepeat({ start, dates }: SeasonRow, saved: SeasonRow): SeasonRow {
  if (
    saved.left?.repeat !== 'too-short' ||
    (start === saved.start && sameValue(dates, saved.dates))
  ) {
    return saved;
  }
  const left = { ...saved.left };
  delete left.repeat;
  return { ...saved, left };
}

const own = (name: string): PlantName => ({ source: 'own', name: name.trim() });

function modelEntry(
  { kind, count, area, harvest, whole }: SeasonCropModel,
  saved: SeasonRow,
  language: Language,
): SeasonEntry | undefined {
  if (kind === 'area' && whole) {
    return { kind: 'whole-space' };
  }
  const value =
    kind === 'count'
      ? parseAmount(count, language)
      : parsePositive(kind === 'area' ? area : harvest);
  if (value === undefined) {
    return saved.entry;
  }
  if (value === null) {
    return undefined;
  }
  switch (kind) {
    case 'count':
      return { kind, amount: value };
    case 'area':
      return { kind, squareMetres: value };
    default:
      return { kind, kilograms: value };
  }
}

/** Whether two rows hold the same values, whatever the order of their keys. */
export function sameRow(a: SeasonRow, b: SeasonRow): boolean {
  return sameValue(a, b);
}

/** Nothing is required but the crop; what is entered must be valid to be saved. */
export function seasonCropSchema(
  crop: SchemaPathTree<SeasonCropModel>,
  language: AppLanguage,
): void {
  validate(crop.names.cropText, ({ value }) =>
    value().trim() ? undefined : { kind: 'crop-blank', message: language.text('cropRequired') },
  );
  // Both dates can wait, but one needs the other. "No date yet" disables them.
  validate(crop.windowStart, ({ value, valueOf }) =>
    !value() && valueOf(crop.windowEnd)
      ? { kind: 'start-missing', message: language.text('windowStartMissing') }
      : undefined,
  );
  validate(crop.windowEnd, ({ value, valueOf }) => {
    const [start, end] = [valueOf(crop.windowStart), value()];
    if (start && !end) {
      return { kind: 'end-missing', message: language.text('windowEndMissing') };
    }
    return start && end && end < start
      ? { kind: 'window-reversed', message: language.text('windowReversed') }
      : undefined;
  });
  validate(crop.count, ({ value }) =>
    parseAmount(value(), language.language()) === undefined
      ? { kind: 'amount-invalid', message: language.text('amountInvalid') }
      : undefined,
  );
  for (const field of [crop.area, crop.harvest]) {
    validate(field, ({ value }) =>
      parsePositive(value()) === undefined
        ? { kind: 'amount-invalid', message: language.text('decimalInvalid') }
        : undefined,
    );
  }
}
