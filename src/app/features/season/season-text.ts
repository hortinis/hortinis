import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type EstimateBasis,
  type SpacingDistance,
  type ValueRange,
} from '../crop-project';
import { countText, goalText } from '../plan/project-text';
import { type PlantingStart, type PlantName } from '../planting';
import { type CropCatalogState } from '../planting/crop-catalog';
import { normalizeName, searchNames } from '../planting/crop-search.rule';
import {
  type SeasonEstimate,
  type SeasonFacts,
  type SeasonNeed,
  type SeasonRow,
} from '../season-draft';
import { type Space } from '../space';
import { contextText, joinedText, type Shown, shownText } from '../suggestion/catalog-text';
import { rowNeeds, spaceArea } from './season-draft.rule';
import { estimateBasis, estimateSeason, plantsPerSquareMetre } from './season-estimate.rule';

type Spacing = NonNullable<EstimateBasis['spacing']>;

/** A row with what the list, the table and the review show of it. */
export interface SeasonRowView {
  row: SeasonRow;
  space: Space | undefined;
  needs: SeasonNeed[];
  /** Missing without an entry, and while the catalog is read. */
  estimate?: SeasonEstimate;
}

export function rowView(
  row: SeasonRow,
  spaces: readonly Space[],
  facts: SeasonFacts | undefined,
): SeasonRowView {
  const space = spaces.find(({ id }) => id === row.spaceId);
  return {
    row,
    space,
    needs: rowNeeds(row, spaces),
    ...(row.entry && facts
      ? { estimate: estimateSeason(row.entry, estimateBasis(row, facts), spaceArea(space)) }
      : {}),
  };
}

/** A note with its label, such as "Growing context:". */
export interface Note {
  label?: MessageKey;
  value: Shown;
}

const settingKeys: Readonly<Record<string, MessageKey>> = {
  outdoor: 'contextOutdoor',
  indoor: 'contextIndoor',
  greenhouse: 'settingGreenhouse',
  'heated-greenhouse': 'contextHeatedGreenhouse',
  'unheated-cover': 'settingUnheatedCover',
  unspecified: 'settingUnspecified',
};

/**
 * "1.3–2", or one figure when both ends round to the same; small areas keep two decimals. A
 * value that would round to 0 keeps its first digit instead: "0.3–1".
 */
export function rangeText(
  { minimum, maximum }: ValueRange,
  digits: number,
  language: AppLanguage,
): string {
  const number = (value: number) => {
    const decimals = digits && value < 0.1 ? 2 : digits;
    return new Intl.NumberFormat(
      language.language(),
      value > 0 && Number(value.toFixed(decimals)) === 0
        ? { maximumSignificantDigits: 1 }
        : { maximumFractionDigits: decimals },
    ).format(value);
  };
  const [from, to] = [number(minimum), number(maximum)];
  return from === to ? from : `${from}⁠–⁠${to}`;
}

/** An estimated value with its unit: "56–267", "1.3–2 m²" or "10.8–12.2 kg". */
export function estimateText(
  kind: keyof SeasonEstimate,
  range: ValueRange,
  language: AppLanguage,
): string {
  const unit = { count: '', area: ' m²', harvest: ' kg' }[kind];
  return `${rangeText(range, kind === 'count' ? 0 : 1, language)}${unit}`;
}

/** "56–267 plants". */
export function plantsText(range: ValueRange, language: AppLanguage): string {
  return language.text(
    language.plural(Math.round(range.maximum), 'plantCountOne', 'plantCountOther'),
    { count: estimateText('count', range, language) },
  );
}

/** "44–133" plants per m². */
export function densityText(spacing: Spacing, language: AppLanguage): string {
  const density = plantsPerSquareMetre(spacing);
  return rangeText(density, density.minimum < 10 ? 1 : 0, language);
}

/** "5–7.5 cm apart, rows 15–30 cm" or "25–30 cm apart each way". */
export function spacingText(spacing: Spacing, language: AppLanguage): string {
  if (spacing.source === 'own') {
    return language.text('spacingRows', {
      inRow: language.number(spacing.withinRow),
      between: language.number(spacing.betweenRows),
    });
  }
  const { withinRow, betweenRows } = spacing.spacing;
  const distance = (value: SpacingDistance) => {
    const text = rangeText(value, 1, language);
    return value.approximate ? language.text('amountAbout', { amount: text }) : text;
  };
  const [inRow, between] = [distance(withinRow), distance(betweenRows)];
  return spacing.source === 'catalog' && spacing.spacing.layout === 'block' && inRow === between
    ? language.text('spacingBlock', { inRow })
    : language.text('spacingRows', { inRow, between });
}

/** What the source says a catalog spacing applies to and how the crop was grown. */
export function spacingNotes(spacing: Spacing, language: AppLanguage): Note[] {
  if (spacing.source === 'own') {
    return [];
  }
  if (spacing.source === 'default') {
    const key = spacing.spacing.method === 'sown' ? 'defaultSpacingSown' : 'defaultSpacingPlanted';
    return [
      { value: { text: language.text(key) } },
      ...contextNotes(spacing.spacing, [], language),
    ];
  }
  const catalog = spacing.spacing;
  const notes: Note[] = [];
  const add = (label: MessageKey | undefined, texts: CatalogSpacing['conditions']) => {
    if (texts.length) {
      notes.push({ ...(label ? { label } : {}), value: joinedText(texts, language) });
    }
  };
  if (catalog.setting) {
    const key = settingKeys[catalog.setting];
    notes.push({ value: { text: key ? language.text(key) : catalog.setting } });
  }
  add('appliesToLabel', catalog.applicability);
  add('whenLabel', catalog.conditions);
  add(undefined, catalog.guidance ? [catalog.guidance] : []);
  add('settingLabel', catalog.sourceSetting ? [catalog.sourceSetting] : []);
  add('qualificationLabel', catalog.qualifications);
  const reference = catalog.withinRow.reference ?? catalog.betweenRows.reference;
  add(undefined, reference ? [reference] : []);
  return [...notes, ...contextNotes(catalog, [], language)];
}

/** The growing context of a catalog value, then the catalog's own notes on it. */
export function contextNotes(
  { context }: CatalogYield | CatalogSpacing | DefaultSpacing,
  written: CatalogYield['notes'],
  language: AppLanguage,
): Note[] {
  const known = contextText(context, language);
  return [
    ...(known ? [{ label: 'growingContextLabel', value: { text: known } } as const] : []),
    // The catalog's notes name their own subject, such as "Growing system: …".
    ...written.map((note) => ({ value: shownText(note, language) })),
  ];
}

/** "14 m²", for a space on the plan. */
export function spaceAreaText(space: Space | undefined, language: AppLanguage): string | undefined {
  const squareMetres = spaceArea(space);
  return squareMetres === undefined
    ? undefined
    : goalText({ kind: 'area', squareMetres }, language);
}

/** What the gardener entered: "60 seeds", "2 m²", "10 kg wanted" or "No amount". */
export function entryText(
  { entry, start }: SeasonRow,
  space: Space | undefined,
  language: AppLanguage,
): string {
  if (!entry) {
    return language.text('noAmount');
  }
  switch (entry.kind) {
    case 'count':
      return countText(start, entry.amount, language);
    case 'whole-space':
      return spaceAreaText(space, language) ?? language.text('wholeSpace');
    case 'harvest':
      return language.text('harvestWanted', { amount: goalText(entry, language) });
    default:
      return goalText(entry, language);
  }
}

/**
 * The estimate a row's summary adds: "about 1.3–2 m²", or "about 40–50 plants" for an area.
 * `wanted` asks for one of them, as the spacings compare the plants of a harvest.
 */
export function mainEstimate(
  { count, area }: SeasonEstimate,
  language: AppLanguage,
  wanted: 'count' | 'area' = area.kind === 'entered' ? 'count' : 'area',
): string | undefined {
  const estimate = wanted === 'count' ? count : area;
  return estimate.kind === 'estimated'
    ? language.text('amountAbout', {
        amount:
          wanted === 'count'
            ? plantsText(estimate, language)
            : estimateText('area', estimate, language),
      })
    : undefined;
}

/** The catalog crop of that exact name, in either language, or else the gardener's own. */
export function typedCrop(
  text: string,
  catalog: CropCatalogState | undefined,
  language: AppLanguage,
): PlantName {
  const wanted = normalizeName(text);
  const crop =
    catalog?.status === 'installed' &&
    searchNames(catalog.crops, text, language.language()).find(({ names }) =>
      [names.en, names.fr].some((known) => known && normalizeName(known) === wanted),
    );
  return crop
    ? { source: 'catalog', subjectId: crop.subjectId, release: catalog.release, names: crop.names }
    : { source: 'own', name: text };
}

/** "4 sowings, 3 weeks apart". */
export function repeatsText(
  start: PlantingStart,
  { count, weeksApart }: NonNullable<SeasonRow['repeat']>,
  language: AppLanguage,
): string {
  const key =
    start === 'sown'
      ? language.plural(weeksApart, 'sowingsApartOne', 'sowingsApartOther')
      : language.plural(weeksApart, 'plantingsApartOne', 'plantingsApartOther');
  return language.text(key, {
    count: language.number(count),
    weeks: language.number(weeksApart),
  });
}

/** "Sowing 2 of 4". */
export function repeatOfText(
  start: PlantingStart,
  index: number,
  count: number,
  language: AppLanguage,
): string {
  return language.text(start === 'sown' ? 'sowingOf' : 'plantingOf', {
    index: language.number(index),
    count: language.number(count),
  });
}

const needKeys: Record<SeasonNeed, MessageKey> = {
  space: 'needSpace',
  dates: 'needDates',
  'space-size': 'needSpaceSize',
};

/** "Still needed: space, dates"; `''` for a ready row. */
export function needsText(needs: readonly SeasonNeed[], language: AppLanguage): string {
  return needs.length
    ? language.text('stillNeeded', {
        list: needs.map((need) => language.text(needKeys[need])).join(', '),
      })
    : '';
}

/** A count with its noun: "8 crop projects". */
export function countedText(
  count: number,
  one: MessageKey,
  other: MessageKey,
  language: AppLanguage,
): string {
  return language.text(language.plural(count, one, other), { count: language.number(count) });
}
