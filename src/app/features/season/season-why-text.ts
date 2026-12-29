import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type ProjectWindow } from '../crop-project';
import { yearlyDayText } from '../plan/last-frost.rule';
import { goalText, windowText } from '../plan/project-text';
import { type PlantName } from '../planting';
import { plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import {
  type CalendarTiming,
  type FilledValues,
  type FrostTiming,
  type NotPlanned,
  type PlanningFacts,
  type PlanningOrigin,
  type PlanningTime,
  type PlanningWindow,
  type PlanningWindows,
  type PlantFamily,
  type RotationStep,
  type SeasonRow,
} from '../season-draft';
import { type Space, type SpaceSun } from '../space';
import { type CatalogText } from '../suggestion';
import { shownText } from '../suggestion/catalog-text';
import { type IndoorSowing, indoorWindow, usesOldFrost } from './planning-dates.rule';
import {
  familyYears,
  notPlanned,
  type PlanningInput,
  rowArea,
  rowUses,
  type SpaceProblem,
  spaceProblems,
  type SpaceUse,
  stayDays,
} from './planning-space.rule';
import { type FilledValue, projectWindows } from './season-draft.rule';
import { calendarBar } from './season-review.rule';
import { rangeText, repeatsText, type RowMarks } from './season-text';
import {
  type DateBar,
  dateBars,
  factsFor,
  filledIn,
  greenGap,
  leftReason,
  reasonState,
  spaceOf,
  wasFilled,
} from './season-why.rule';

/** Where a part of a reason comes from. `info` is a plain note. */
export type Origin = 'catalog' | 'frost' | 'garden' | 'rule' | 'info';

/** What the gardener can do about a reason. */
export interface ReasonAction {
  kind: 'set-sun' | 'set-frost' | 'open-space';
  label: string;
  spaceId?: HortinisUuid;
}

export interface ReasonLine {
  origin: Origin;
  /** Shown first, in bold. */
  lead?: string;
  text: string;
  source?: Omit<PlanningOrigin, 'id'>;
  regions?: CatalogText[];
  action?: ReasonAction;
}

/** The small calendar of filled dates. */
export interface ReasonBars {
  months: string[];
  rows: { label: string; text: string; left: number; width: number; used: boolean }[];
  /** The same in one sentence, for a screen reader. */
  spoken: string;
}

/** Why a value was filled in, or left empty. */
export interface Reason {
  kind: 'filled' | 'left';
  /** Left empty: the reason in one sentence. */
  title?: string;
  origins: Exclude<Origin, 'info'>[];
  bars?: ReasonBars;
  /** Every space with its problems. */
  spaces?: { id: HortinisUuid; name: string; text: string }[];
  lines: ReasonLine[];
}

const sunKeys: Record<SpaceSun, MessageKey> = {
  'full-sun': 'fullSun',
  'partial-shade': 'partialShade',
  shade: 'shade',
};

const familyKeys: Record<Exclude<PlantFamily, 'other'>, MessageKey> = {
  onion: 'familyOnion',
  cabbage: 'familyCabbage',
  nightshade: 'familyNightshade',
  carrot: 'familyCarrot',
  squash: 'familySquash',
  pea: 'familyPea',
  beet: 'familyBeet',
  lettuce: 'familyLettuce',
  grass: 'familyGrass',
};

const stepKeys: Record<RotationStep, MessageKey> = {
  beans: 'stepBeans',
  leaves: 'stepLeaves',
  roots: 'stepRoots',
  fruits: 'stepFruits',
};

const stepsBefore: Record<RotationStep, RotationStep> = {
  beans: 'fruits',
  leaves: 'beans',
  roots: 'leaves',
  fruits: 'roots',
};

const valueKeys: Record<FilledValue, MessageKey> = {
  space: 'needSpace',
  start: 'needStart',
  dates: 'needDates',
  repeat: 'valueRepeat',
  entry: 'valueArea',
};

const shortReasons: Record<NotPlanned, MessageKey> = {
  'own-crop': 'ownCropShort',
  lasting: 'lastingShort',
  'not-in-catalog': 'notInCatalogWhy',
};

/** The name of a value as the lists of a row write it: "space", "Sow or Plant", "area". */
export const valueText = (value: FilledValue, language: AppLanguage) =>
  language.text(valueKeys[value]);

export const capital = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/**
 * The reasons of a season draft in words. `input` is what a run would plan with now, missing
 * while it is read; catalog facts, spaces and problems are read live from it.
 */
export class SeasonWhy {
  constructor(
    private readonly language: AppLanguage,
    private readonly today: LocalDate,
    private readonly spaces: readonly Space[],
    private readonly input: PlanningInput | undefined,
  ) {}

  facts(row: SeasonRow): PlanningFacts | undefined {
    return factsFor(row, this.input);
  }

  isGreen(row: SeasonRow): boolean {
    const facts = this.facts(row);
    return facts?.status === 'facts' && !!facts.greenManure;
  }

  marks(row: SeasonRow): RowMarks {
    const facts = this.facts(row);
    const green = this.isGreen(row);
    const filled = filledIn(row);
    const note = this.spaceNote(row);
    const left = this.shortReason(row);
    const gap = green && this.input && facts && greenGap(row, this.input, facts);
    const indoors = row.seedlings && this.indoors(row);
    return {
      ...(facts ? { facts } : {}),
      green,
      ...(green
        ? { tag: this.language.text('greenManure') }
        : facts && notPlanned(facts) === 'lasting'
          ? { tag: this.language.text('yoursToPlan') }
          : {}),
      filled: new Set(filled),
      ...(filled.length
        ? {
            filledText: this.language.text('filledInList', {
              list: filled.map((value) => valueText(value, this.language)).join(', '),
            }),
          }
        : {}),
      fresh: !wasFilled(row),
      ...(left ? { left } : {}),
      ...(note ? { note } : {}),
      oldFrost: !!this.input && usesOldFrost(row, this.input.lastFrost),
      ...(gap && gap.next && row.filled?.dates ? { freeBy: this.freeBy(gap.next.from) } : {}),
      ...(indoors && indoors !== 'over'
        ? {
            seedlings: this.language.text('seedlingsLine', {
              window: this.window({ start: indoors.due, end: indoors.until }),
            }),
          }
        : {}),
    };
  }

  /** The seedlings of a planted row, sown indoors: when, `over`, or nothing in the catalog. */
  indoors(row: SeasonRow): IndoorSowing | 'over' | undefined {
    const facts = this.facts(row);
    return facts && indoorWindow(row, facts, this.input?.lastFrost, this.today);
  }

  seedlingsTitle(row: SeasonRow): string {
    return this.language.text('sowIndoorsTask', { crop: this.rowName(row) });
  }

  dueText({ due, until }: { due: LocalDate; until: LocalDate }): string {
    return this.language.text('dueUntil', { due: this.day(due), until: this.day(until) });
  }

  // Filled values

  /** Why a space was filled in, or left empty. */
  space(row: SeasonRow): Reason | undefined {
    if (!row.filled?.space) {
      return row.spaceId ? undefined : this.leftSpace(row);
    }
    const lost = this.lostReason(row, 'space');
    if (lost) {
      return lost;
    }
    const facts = this.facts(row);
    const space = this.spaces.find(({ id }) => id === row.spaceId);
    if (facts?.status !== 'facts' || !space || !this.input) {
      return filled([]);
    }
    const { from, free, needs, sun, before } = row.filled.space;
    const [name, crop] = [space.name, this.crop(row.crop)];
    const green = !!facts.greenManure;
    const family = facts.family;
    const years = family && familyYears[family.family];
    const familyName = this.family(family?.family);
    const lines: ReasonLine[] = [];
    if (before?.kind === 'same-family') {
      lines.push({
        origin: 'rule',
        lead: this.text('sameFamily', { crop: this.crop(before.crop), year: before.year }),
        text: [
          ...this.fullSpaces(row),
          ...(years ? [this.text('familyWait', { years, family: familyName })] : []),
        ].join(' '),
      });
    } else {
      const step = before && facts.step?.step;
      const rule = [
        ...(step
          ? [
              this.text('stepOrder', {
                step: this.text(stepKeys[step]),
                before: this.text(stepKeys[stepsBefore[step]]),
              }),
            ]
          : []),
        ...(years ? [this.text('noFamily', { years, family: familyName })] : []),
        ...(green ? [this.text('greenLargest')] : []),
      ];
      if (rule.length) {
        lines.push({
          origin: 'rule',
          ...(before
            ? {
                lead: this.text('afterCrop', { crop: this.crop(before.crop), year: before.year }),
              }
            : {}),
          text: rule.join(' '),
        });
      }
    }
    if (before?.kind === 'same-family' && family) {
      lines.push({
        origin: 'catalog',
        text: this.text('familyOf', { crop, family: familyName }),
        source: family,
      });
    } else if (before && facts.step) {
      lines.push({
        origin: 'catalog',
        text: this.text('stepOf', { crop, step: this.text(stepKeys[facts.step.step]) }),
        source: facts.step,
      });
    } else if (green && !facts.step) {
      lines.push({ origin: 'catalog', text: this.text('noStep', { crop }) });
    }
    if (!sun && facts.sun) {
      lines.push({
        origin: 'garden',
        lead: this.text('sunUnknown', { space: name }),
        text: '',
        ...(space.sun
          ? {}
          : { action: { kind: 'set-sun' as const, label: this.text('setItsSun') } }),
      });
    }
    const room = { space: name, area: this.area(free), date: this.day(from) };
    lines.push({
      origin: 'garden',
      text: [
        ...(sun ? [this.text('sunIs', { space: name, sun: this.sun([sun]) })] : []),
        green
          ? this.text('greenEmpty', room)
          : needs === undefined
            ? this.text('roomFree', room)
            : this.text('roomFor', { ...room, needs: this.area(needs) }),
        this.text('onlyRecorded'),
      ].join(' '),
    });
    const filling = spaceOf(row, this.input)
      ?.uses.filter(({ fills, until }) => fills && !!until && until < from)
      .sort((a, b) => ((a.until ?? '') < (b.until ?? '') ? 1 : -1))[0];
    if (filling?.until) {
      lines.push({
        origin: 'rule',
        text: this.text('fillsUntil', {
          crop: this.crop(filling.crop),
          date: this.day(filling.until),
        }),
      });
    }
    if (facts.sun) {
      lines.push({
        origin: 'catalog',
        text: this.text('growsIn', { crop, sun: this.sun(facts.sun.accepts) }),
        source: facts.sun,
      });
    }
    return filled(lines);
  }

  method(row: SeasonRow): Reason | undefined {
    if (!row.filled?.start) {
      return undefined;
    }
    const facts = this.facts(row);
    const used =
      facts?.status === 'facts'
        ? facts.defaults.find(({ factId }) => factId === row.filled?.start?.factId)
        : undefined;
    return (
      this.lostReason(row, 'start') ??
      filled(
        used
          ? [
              {
                origin: 'catalog',
                text: this.text('methodWhy', {
                  method: this.text(used.method === 'sown' ? 'methodSowing' : 'methodPlanting'),
                }),
                source: used,
              },
            ]
          : [],
      )
    );
  }

  /** The note under an empty Sow or Plant: the usual way, or why there is none. */
  usualMethod(row: SeasonRow): string | undefined {
    const facts = this.facts(row);
    if (row.start || facts?.status !== 'facts' || notPlanned(facts)) {
      return undefined;
    }
    const [usual, ...others] = facts.defaults.filter(
      ({ scope }) => scope === facts.defaults[0]?.scope,
    );
    if (!usual) {
      return this.text('noUsualMethod');
    }
    return others.some(({ method }) => method !== usual.method)
      ? this.text('bothMethods')
      : `${this.text(usual.method === 'sown' ? 'usuallySown' : 'usuallyPlanted')} · ${this.text('originCatalog')}`;
  }

  dates(row: SeasonRow): Reason | undefined {
    const reason = row.filled?.dates;
    if (!reason || !row.dates || row.dates === 'no-date') {
      return this.leftDates(row);
    }
    const facts = this.facts(row);
    const lost = this.lostReason(row, 'dates');
    if (lost || facts?.status !== 'facts' || !row.start) {
      return lost ?? filled([]);
    }
    return reason.rule === 'green-manure'
      ? this.greenDates(row, row.dates, facts)
      : this.windowReason(
          reason,
          row.dates,
          facts.windows[row.start],
          this.crop(row.crop),
          row.start === 'sown',
          !!row.repeat,
        );
  }

  /** Why the seedlings are sown indoors on those days. */
  seedlings(row: SeasonRow, { dates, reason }: IndoorSowing): Reason | undefined {
    const facts = this.facts(row);
    return facts?.status === 'facts'
      ? this.windowReason(reason, dates, facts.windows.indoors, this.crop(row.crop), true, false)
      : undefined;
  }

  repeat(row: SeasonRow): Reason | undefined {
    const facts = this.facts(row);
    const [first, windows] = [row.dates, projectWindows(row)];
    if (!row.repeat || !first || first === 'no-date') {
      return undefined;
    }
    const plant = row.start === 'planted';
    const left = leftReason(row, 'repeat');
    const problem: ReasonLine[] = left
      ? [
          {
            origin: 'info',
            text: this.text(
              left === 'no-picking-period'
                ? 'noPickingPeriod'
                : plant
                  ? 'repeatTooShortPlant'
                  : 'repeatTooShort',
            ),
          },
        ]
      : [];
    if (!row.filled?.repeat) {
      return undefined;
    }
    const lost = this.lostReason(row, 'repeat');
    if (lost) {
      return lost;
    }
    const picking = facts?.status === 'facts' ? facts.harvest.picking : undefined;
    if (!row.filled.repeat.factId || !picking) {
      return filled([
        ...(left ? [] : [{ origin: 'rule' as const, text: this.text('repeatStarting') }]),
        ...problem,
      ]);
    }
    return filled([
      {
        origin: 'catalog',
        text: this.text(plant ? 'repeatSuggestedPlant' : 'repeatSuggested', {
          apart: this.period({
            minimum: row.repeat.weeksApart,
            maximum: row.repeat.weeksApart,
            unit: 'wk',
          }),
          picked: this.period(picking),
        }),
        source: picking,
      },
      {
        origin: 'rule',
        text: this.text(plant ? 'repeatFitsPlant' : 'repeatFits', {
          count: this.language.number(row.repeat.count),
          start: this.day(first.start),
          end: this.day(windows.at(-1)?.end ?? first.end),
        }),
      },
      ...problem,
    ]);
  }

  /** The gardener's own numbers of a repeat, when they do not fit in the dates filled in. */
  repeatNote(row: SeasonRow): string | undefined {
    if (!row.repeat || row.filled?.repeat || leftReason(row, 'repeat') !== 'too-short') {
      return undefined;
    }
    return row.repeat.count > 2
      ? this.text('repeatDoesNotFit', {
          repeats: repeatsText(row.start, row.repeat, this.language),
        })
      : this.text(row.start === 'planted' ? 'repeatTooShortPlant' : 'repeatTooShort');
  }

  amount(row: SeasonRow): Reason | undefined {
    const reason = row.filled?.entry;
    if (!reason) {
      return undefined;
    }
    const lost = this.lostReason(row, 'entry');
    if (lost) {
      return lost;
    }
    const name = this.spaces.find(({ id }) => id === row.spaceId)?.name;
    if (!name) {
      return filled([]);
    }
    const area = this.area(reason.free);
    if (this.isGreen(row)) {
      return filled([{ origin: 'garden', text: this.text('greenArea', { space: name, area }) }]);
    }
    return filled([
      {
        origin: 'garden',
        text: [
          this.text('areaLeft', { space: name, area }),
          reason.sharedBy > 1
            ? this.text('areaShared', { area, count: this.language.number(reason.sharedBy) })
            : this.text('areaNotShared'),
        ].join(' '),
      },
      { origin: 'rule', text: this.text('areaRule') },
    ]);
  }

  /** Why no area was filled in, for a row with a space. */
  amountNote(row: SeasonRow): string | undefined {
    const space = this.spaces.find(({ id }) => id === row.spaceId);
    if (row.entry || !space || !wasFilled(row)) {
      return undefined;
    }
    if (leftReason(row, 'entry') === 'space-not-on-plan' && !space.rectangle) {
      return this.text('sizeNeeded', { space: space.name });
    }
    return this.problemsOf(row, space.id).some(({ kind }) => kind === 'full')
      ? this.text('noAreaToShare', { space: space.name })
      : undefined;
  }

  // Empty values

  /** One sentence for a crop Hortinis does not plan at all. */
  unplanned(row: SeasonRow): string | undefined {
    const facts = this.facts(row);
    const reason = facts && facts.status !== 'no-catalog' ? notPlanned(facts) : undefined;
    if (!reason) {
      return undefined;
    }
    return reason === 'own-crop'
      ? this.text('ownCropWhy', { crop: this.crop(row.crop) })
      : this.text(reason === 'lasting' ? 'lastingWhy' : 'notInCatalogWhy');
  }

  /** Every space with its problems, for "Choose a space anyway". */
  anyway(row: SeasonRow): { intro: string; spaces: NonNullable<Reason['spaces']> } {
    const facts = this.facts(row);
    const crop = this.crop(row.crop);
    const known = facts?.status === 'facts' ? facts : undefined;
    const area = known && rowArea(row, known);
    const until = known && rowUses(row, known, area ?? 0).at(-1)?.until;
    const dates = row.dates !== 'no-date' ? row.dates : undefined;
    const intro = known?.greenManure
      ? [this.text('greenNoFit'), this.greenNeeds(known)].join(' ')
      : area !== undefined && dates && until && known?.sun
        ? this.text('anywayIntro', {
            crop,
            area: this.area(area),
            sun: this.sun(known.sun.accepts),
            start: this.day(dates.start),
            end: this.day(until),
          })
        : this.text('anywayShort', { crop });
    return { intro, spaces: this.spaceList(row) };
  }

  private leftSpace(row: SeasonRow): Reason | undefined {
    const left = leftReason(row, 'space');
    const facts = this.facts(row);
    if (!left || facts?.status !== 'facts' || !this.input) {
      return undefined;
    }
    if (left === 'needs-method' || left === 'needs-dates') {
      return {
        kind: 'left',
        title: this.text(left === 'needs-method' ? 'chooseStartFirst' : 'enterDatesFirst'),
        origins: [],
        lines: [],
      };
    }
    if (left !== 'none-fits' && left !== 'none-on-plan') {
      return undefined;
    }
    const title = this.noSpaceText(row, facts);
    const lines: ReasonLine[] = [];
    const [window] = facts.windows.sown.calendar;
    if (facts.greenManure) {
      lines.push({
        origin: 'catalog',
        text: this.greenNeeds(facts),
        source: window ?? facts.greenManure.stays[0]!,
        ...(window ? { regions: window.regions } : {}),
      });
    }
    const problems = spaceProblems(row, this.input);
    const full = problems.flatMap(({ spaceId, problems: found }) =>
      found.some(({ kind }) => kind === 'sun')
        ? []
        : found.flatMap((problem) =>
            problem.kind === 'full' ? problem.by.map((use) => ({ spaceId, use })) : [],
          ),
    );
    const overdue = full.find(({ use }) => use.keeps === 'overdue');
    if (overdue) {
      const space = this.spaces.find(({ id }) => id === overdue.spaceId);
      lines.push({
        origin: 'info',
        text: this.text(overdue.use.fills ? 'wholeUntilCleared' : 'usedUntilCleared'),
        action: {
          kind: 'open-space',
          label: this.text('openNamed', { space: space?.name ?? '' }),
          spaceId: overdue.spaceId,
        },
      });
    } else {
      const free = full.flatMap(({ use }) => this.freeAgain(use) ?? [])[0];
      if (free) {
        lines.push({ origin: 'rule', text: free });
      }
    }
    if (!facts.greenManure && rowArea(row, facts) !== undefined) {
      lines.push({ origin: 'info', text: this.text('fewerPlants') });
    }
    return { kind: 'left', title, origins: [], spaces: this.spaceList(row), lines };
  }

  private leftDates(row: SeasonRow): Reason | undefined {
    const left = leftReason(row, 'dates');
    const facts = this.facts(row);
    const green = facts?.status === 'facts' && !!facts.greenManure;
    const title =
      left === 'needs-method'
        ? this.text('chooseStartFirst')
        : left === 'no-dates'
          ? green
            ? this.text('greenNoDatesText', { crop: this.crop(row.crop) })
            : this.text('noCatalogDates')
          : left === 'no-time'
            ? this.text('greenNoFit')
            : undefined;
    return title ? { kind: 'left', title, origins: [], lines: [] } : undefined;
  }

  /** The first reason something is missing, for the lists: one short line. */
  private shortReason(row: SeasonRow): string | undefined {
    const [space, start, dates] = [
      leftReason(row, 'space'),
      leftReason(row, 'start'),
      leftReason(row, 'dates'),
    ];
    for (const reason of [space, start, dates]) {
      if (reason === 'own-crop' || reason === 'lasting' || reason === 'not-in-catalog') {
        return this.text(shortReasons[reason]);
      }
    }
    if (start) {
      return this.text(start === 'both-methods' ? 'bothMethodsShort' : 'noUsualMethod');
    }
    const facts = this.facts(row);
    if (dates === 'no-dates') {
      const green = facts?.status === 'facts' && !!facts.greenManure;
      return this.text(green ? 'greenNoDates' : 'noCatalogDates');
    }
    if (space === 'none-fits' || space === 'none-on-plan') {
      return facts?.status === 'facts' ? this.noSpaceText(row, facts) : undefined;
    }
    return dates === 'no-time' ? this.text('greenNoFit') : undefined;
  }

  private noSpaceText(row: SeasonRow, facts: Extract<PlanningFacts, { status: 'facts' }>): string {
    if (!this.spaces.some(({ rectangle }) => rectangle)) {
      return this.text('noneOnPlan');
    }
    if (facts.greenManure) {
      return this.text('greenNoFit');
    }
    if (!row.dates || row.dates === 'no-date') {
      return this.text('noSpaceFits');
    }
    const date = this.day(row.dates.start);
    const area = rowArea(row, facts);
    if (area === undefined) {
      return this.text('noSpaceRoom', { date });
    }
    if (!facts.sun) {
      return this.text('noSpaceFree', { area: this.area(area), date });
    }
    const sunny = facts.sun.accepts.length === 1 && facts.sun.accepts[0] === 'full-sun';
    return this.text(sunny ? 'noSunnySpace' : 'noSpaceWithSun', { area: this.area(area), date });
  }

  // Spaces

  private spaceNote(row: SeasonRow): string | undefined {
    const space = this.spaces.find(({ id }) => id === row.spaceId);
    if (!space) {
      return undefined;
    }
    const reason = row.filled?.space;
    if (!reason) {
      return this.placedNote(row);
    }
    if (row.reasonsFor) {
      return undefined;
    }
    if (reason.before) {
      const { kind, crop, year } = reason.before;
      return this.text(kind === 'same-family' ? 'sameFamily' : 'afterCrop', {
        crop: this.crop(crop),
        year,
      });
    }
    const facts = this.facts(row);
    return !reason.sun && facts?.status === 'facts' && facts.sun
      ? this.text('sunIs', { space: space.name, sun: this.text('problemSunUnknown') })
      : undefined;
  }

  /** "North bed: partial shade, needs full sun, full until about 31 October." */
  placedNote(row: SeasonRow): string | undefined {
    const space = this.spaces.find(({ id }) => id === row.spaceId);
    if (!space || row.filled?.space) {
      return undefined;
    }
    const problems = this.problemsOf(row, space.id).map((problem) =>
      this.problem(problem, this.facts(row)),
    );
    return problems.length
      ? this.text('sunIs', { space: space.name, sun: problems.join(', ') })
      : undefined;
  }

  private problemsOf(row: SeasonRow, spaceId: HortinisUuid): SpaceProblem[] {
    // Without its facts, a crop just changed would be judged by the one before.
    return this.input && this.facts(row)
      ? (spaceProblems(row, this.input).find((found) => found.spaceId === spaceId)?.problems ?? [])
      : [];
  }

  private spaceList(row: SeasonRow): NonNullable<Reason['spaces']> {
    const facts = this.facts(row);
    if (!this.input || !facts) {
      return [];
    }
    const separator = this.language.language() === 'fr' ? ' ; ' : '. ';
    return spaceProblems(row, this.input).flatMap(({ spaceId, problems }) => {
      const space = this.spaces.find(({ id }) => id === spaceId);
      if (!space) {
        return [];
      }
      const texts = problems.map((problem) => this.problem(problem, facts));
      if (texts.length && !space.sun && facts.status === 'facts' && facts.sun) {
        texts.push(this.text('problemSunUnknown'));
      }
      return [
        {
          id: spaceId,
          name: space.name,
          text: texts.length
            ? capital(
                texts.map((text) => (separator === '. ' ? capital(text) : text)).join(separator),
              )
            : this.text('noProblemNow'),
        },
      ];
    });
  }

  private problem(problem: SpaceProblem, facts: PlanningFacts | undefined): string {
    switch (problem.kind) {
      case 'not-on-plan':
        return this.text('problemPlan');
      case 'sun':
        return this.text('problemSun', {
          sun: this.sun([problem.sun]),
          needs: facts?.status === 'facts' && facts.sun ? this.sun(facts.sun.accepts) : '',
        });
      case 'full': {
        const overdue = problem.by.find(({ keeps }) => keeps === 'overdue');
        if (overdue) {
          return this.text(
            overdue.start === 'planted' ? 'problemOverduePlanted' : 'problemOverdue',
            { crop: this.crop(overdue.crop), date: this.day(overdue.from) },
          );
        }
        return problem.until
          ? this.text('problemFullUntil', { date: this.day(problem.until) })
          : this.text('problemFull');
      }
      case 'too-small':
        return this.text('problemSmall', {
          area: this.area(problem.free),
          needs: this.area(problem.needs),
        });
      case 'empty-too-late':
        return this.text('problemLate', {
          date: this.day(problem.emptyFrom),
          last: this.day(problem.lastSowing),
        });
      default:
        return this.text('problemShort', {
          date: this.day(problem.until),
          time: this.weeks(problem.needsDays),
        });
    }
  }

  /** "West bed: full until about 12 December.", for the other spaces with enough sun. */
  private fullSpaces(row: SeasonRow): string[] {
    if (!this.input) {
      return [];
    }
    return spaceProblems(row, this.input).flatMap(({ spaceId, problems }) => {
      const space = this.spaces.find(({ id }) => id === spaceId);
      const [problem] = problems;
      return space &&
        spaceId !== row.spaceId &&
        problem &&
        problem.kind !== 'sun' &&
        problem.kind !== 'not-on-plan'
        ? [this.text('sunIs', { space: space.name, sun: this.problem(problem, this.facts(row)) })]
        : [];
    });
  }

  /** "Tomato: planted by 29 May, up to 120 days to harvest, …, so about 12 December." */
  private freeAgain({ crop, facts, start, from, until, fills }: SpaceUse): string | undefined {
    if (facts.status !== 'facts' || facts.greenManure || !start || !until) {
      return undefined;
    }
    const { sown, planted, picking } = facts.harvest;
    const days = stayDays(facts, start, { start: from, end: from });
    const harvest = start === 'planted' ? (planted ?? sown) : sown;
    if (days === undefined || !harvest || !picking) {
      return undefined;
    }
    return [
      this.text(start === 'planted' ? 'freePlanted' : 'freeSown', {
        crop: this.crop(crop),
        date: this.day(addDays(until, -days)),
        days: this.language.number(harvest.longestDays),
        picking: this.weeks(picking.longestDays),
        end: this.day(until),
      }),
      ...(start === 'planted' && !planted ? [this.text('countedFromPlantingDay')] : []),
      ...(fills ? [this.text('fillsUntil', { crop: this.crop(crop), date: this.day(until) })] : []),
    ].join(' ');
  }

  // Dates

  private windowReason(
    reason: NonNullable<FilledValues['dates']>,
    dates: ProjectWindow,
    windows: PlanningWindows,
    crop: string,
    sow: boolean,
    split: boolean,
  ): Reason {
    const found = dateBars(reason, dates, windows, split);
    if (!found) {
      return filled([{ origin: 'info', text: this.text('sourceGone') }]);
    }
    const { frost, calendar, others, used } = found;
    const lines: ReasonLine[] = [];
    if (frost && reason.lastFrost?.kind === 'date') {
      const day = this.frostDay(reason.lastFrost);
      lines.push({
        origin: 'frost',
        text: `${this.offsets(frost.rule.timing, day)}. ${this.text('frostAverage', { date: day })}`,
        source: frost.rule,
        regions: frost.rule.regions,
      });
    }
    if (calendar) {
      lines.push({
        origin: 'catalog',
        text: `${this.text('barCalendar')} · ${this.window(calendar.window)}`,
        source: calendar.rule,
        regions: calendar.rule.regions,
      });
    }
    if (reason.rule === 'frost') {
      lines.push({
        origin: 'catalog',
        text: this.text(sow ? 'frostAloneSow' : 'frostAlonePlant', { crop }),
      });
    } else if (reason.rule === 'calendar') {
      const unset = reason.frostRuleId && !reason.lastFrost;
      lines.push({
        origin: reason.frostRuleId ? 'frost' : 'catalog',
        text: !reason.frostRuleId
          ? this.text('calendarAlone', { crop })
          : this.text(unset ? 'calendarUnset' : 'calendarNoFrost'),
        ...(unset && !this.input?.lastFrost
          ? { action: { kind: 'set-frost' as const, label: this.text('setFrost') } }
          : {}),
      });
    }
    const both = reason.rule === 'shared' || reason.rule === 'later';
    const rule = [
      ...(both ? [this.text(reason.rule === 'shared' ? 'sharedRule' : 'laterRule')] : []),
      ...(both && others.length
        ? [
            this.text('otherCalendars', {
              windows: others.map((window) => this.window(window)).join(', '),
            }),
          ]
        : []),
      ...(split ? [this.text(sow ? 'splitRule' : 'splitRulePlant')] : []),
    ];
    if (rule.length) {
      lines.push({ origin: 'rule', text: rule.join(' ') });
    }
    const usedKey: MessageKey =
      reason.rule === 'shared'
        ? split
          ? 'barShared'
          : 'barBoth'
        : reason.rule === 'later'
          ? 'barLater'
          : 'barAlone';
    const bars = [
      ...(both && frost ? [{ key: 'barFrost' as const, bar: frost, used: false }] : []),
      ...(both && calendar ? [{ key: 'barCalendar' as const, bar: calendar, used: false }] : []),
      { key: usedKey, bar: { window: used }, used: !split },
      ...(split ? [{ key: 'barFirst' as const, bar: { window: dates }, used: true }] : []),
    ];
    // The calendar used alone is said in words: one bar explains nothing.
    return reason.rule === 'calendar' && !split
      ? filled(lines)
      : { ...filled(lines), bars: this.bars(found.months, bars) };
  }

  private greenDates(
    row: SeasonRow,
    dates: ProjectWindow,
    facts: Extract<PlanningFacts, { status: 'facts' }>,
  ): Reason {
    const { emptyFrom, next, calendarRuleId } = row.filled!.dates!;
    const found = dateBars({ rule: 'calendar', calendarRuleId }, dates, facts.windows.sown);
    if (!found?.calendar) {
      return filled([{ origin: 'info', text: this.text('sourceGone') }]);
    }
    const { window, rule } = found.calendar;
    const space = this.spaces.find(({ id }) => id === row.spaceId);
    const lines: ReasonLine[] = [
      {
        origin: 'catalog',
        text: this.greenNeeds(facts, rule),
        source: rule,
        regions: rule.regions,
      },
    ];
    const free = row.filled?.entry?.free ?? row.filled?.space?.free;
    if (space && free !== undefined) {
      lines.push({
        origin: 'garden',
        text: this.text('greenEmpty', {
          space: space.name,
          area: this.area(free),
          date: this.day(emptyFrom ?? dates.start),
        }),
      });
    }
    if (space) {
      lines.push({
        origin: 'rule',
        text: next
          ? this.text('greenRule', {
              time: this.weeks(stayDays(facts, 'sown', dates) ?? 0),
              date: this.day(dates.end),
            })
          : this.text('greenRuleNoNext'),
      });
    }
    const empty: DateBar = {
      window: { start: emptyFrom ?? window.start, end: next ? dates.end : window.end },
      ...(next ? {} : { open: true }),
    };
    return {
      ...filled(lines),
      bars: this.bars(found.months, [
        { key: 'barCalendar', bar: found.calendar, used: false },
        ...(space ? [{ key: 'barEmpty' as const, bar: empty, used: false }] : []),
        { key: space ? 'barBoth' : 'barAlone', bar: { window: dates }, used: true },
      ]),
    };
  }

  /** "Sowing dates: … In the ground 26–30 weeks, then wait 3–4 weeks before the next crop." */
  private greenNeeds(
    facts: Extract<PlanningFacts, { status: 'facts' }>,
    window?: PlanningWindow<CalendarTiming>,
  ): string {
    const { stays, wait } = facts.greenManure ?? { stays: [] };
    const windows = window ? [window] : facts.windows.sown.calendar;
    const stay = stays.find(({ season }) => !!window && season === window.season) ?? stays[0];
    return [
      ...(windows.length
        ? [
            this.text('greenSowingDates', {
              window: windows.map(({ timing }) => this.yearly(timing)).join(', '),
            }),
          ]
        : []),
      ...(stay
        ? [
            this.text(wait ? 'greenStayWait' : 'greenStay', {
              stay: this.period(stay),
              wait: wait ? this.period(wait) : '',
            }),
          ]
        : []),
    ].join(' ');
  }

  /** What comes before and after a green manure, as the three rows of "Between". */
  between(row: SeasonRow) {
    const facts = this.facts(row);
    const gap = facts && this.input && row.spaceId ? greenGap(row, this.input, facts) : undefined;
    if (!gap) {
      return undefined;
    }
    const { before, stay, digIn, wait, next } = gap;
    const stage = stay?.before && shownText(stay.before, this.language).text;
    const digInText = stage
      ? this.text(digIn ? 'digInBy' : 'digIn', { stage, date: digIn ? this.day(digIn) : '' })
      : digIn && this.text('digInDay', { date: this.day(digIn) });
    const dated = row.dates && row.dates !== 'no-date' ? row.dates : undefined;
    return {
      before: before && {
        crop: this.crop(before.crop),
        text: this.text('finishedBy', { date: this.day(before.until) }),
      },
      sow: dated
        ? this.text('sowOn', { window: this.window(dated) })
        : this.text(leftReason(row, 'dates') === 'no-dates' ? 'greenNoDates' : 'noDateYet'),
      digIn: digInText,
      // The day the space must be free holds for the dates a run chose, not for any typed ones.
      freeBy: next && row.filled?.dates && !row.reasonsFor ? this.freeBy(next.from) : undefined,
      wait: next && wait && this.text('greenWaitIncluded', { wait: this.period(wait) }),
      next: next && {
        crop: this.crop(next.crop),
        text: this.text('plannedFrom', { date: this.day(next.from) }),
      },
    };
  }

  private bars(
    months: readonly LocalDate[],
    rows: { key: MessageKey; bar: DateBar; used: boolean }[],
  ): ReasonBars {
    const names = new Intl.DateTimeFormat(dateLocale(this.language.language()), {
      // More than six short names do not fit on a phone.
      month: months.length > 6 ? 'narrow' : 'short',
      timeZone: 'UTC',
    });
    const shown = rows.map(({ key, bar: { window, open }, used }) => ({
      label: this.text(key),
      text: open ? this.text('fromDay', { date: this.day(window.start) }) : this.window(window),
      ...calendarBar(window, months),
      used,
    }));
    return {
      months: months.map((month) => capital(names.format(new Date(`${month}T00:00:00Z`)))),
      rows: shown,
      spoken: shown.map(({ label, text }) => `${label}, ${text}.`).join(' '),
    };
  }

  private offsets({ startOffsetDays: from, endOffsetDays: to }: FrostTiming, date: string): string {
    const number = (value: number) => this.language.number(Math.abs(value));
    if (from === to) {
      return this.text(from < 0 ? 'fromDaysBefore' : 'fromDaysAfter', {
        count: number(from),
        date,
      });
    }
    const key = to <= 0 ? 'daysBefore' : from < 0 ? 'daysAround' : 'daysAfter';
    return this.text(key, { from: number(from), to: number(to), date });
  }

  // Words

  /** The reason to show instead when the filled one no longer holds. */
  private lostReason(row: SeasonRow, value: FilledValue): Reason | undefined {
    const state = reasonState(row, value, this.facts(row));
    if (state === 'holds') {
      return undefined;
    }
    const crop = row.reasonsFor ? plantingText(row.reasonsFor, this.language.language()) : '';
    return filled([
      {
        origin: 'info',
        text: this.text(state === 'other-crop' ? 'filledForOther' : 'sourceGone', { crop }),
      },
    ]);
  }

  private freeBy(next: LocalDate): string {
    return this.text('mustBeFree', { date: this.day(addDays(next, -1)) });
  }

  private text(key: MessageKey, parameters?: Readonly<Record<string, unknown>>): string {
    return this.language.text(key, parameters);
  }

  private crop(name: PlantName): string {
    return plantNameText(name, this.language.language()).text;
  }

  private rowName(row: SeasonRow): string {
    return plantingText(row, this.language.language());
  }

  day(date: LocalDate): string {
    return dayText(date, dateLocale(this.language.language()), this.today);
  }

  frostDay({ month, day }: { month: number; day: number }): string {
    return yearlyDayText(month, day, dateLocale(this.language.language()));
  }

  private window(window: ProjectWindow): string {
    return windowText(window, this.language, this.today);
  }

  private yearly({ start, end }: CalendarTiming): string {
    return `${this.frostDay(start)} – ${this.frostDay(end)}`;
  }

  private area(squareMetres: number): string {
    return goalText(
      { kind: 'area', squareMetres: Math.round(squareMetres * 100) / 100 },
      this.language,
    );
  }

  /** "full sun or partial shade". */
  private sun(accepts: readonly SpaceSun[]): string {
    return new Intl.ListFormat(this.language.language(), { type: 'disjunction' }).format(
      accepts.map((sun) => this.text(sunKeys[sun]).toLocaleLowerCase()),
    );
  }

  private family(family: PlantFamily | undefined): string {
    return family && family !== 'other' ? this.text(familyKeys[family]) : '';
  }

  private weeks(days: number): string {
    return this.period({ minimum: days / 7, maximum: days / 7, unit: 'wk' });
  }

  /** "2–3 weeks", "1 week" or "120 days". */
  private period({ minimum, maximum, unit }: Pick<PlanningTime, 'minimum' | 'maximum' | 'unit'>) {
    const [from, to] = [minimum ?? maximum ?? 0, maximum ?? minimum ?? 0];
    const count = rangeText({ minimum: from, maximum: to }, 0, this.language);
    const keys: Record<PlanningTime['unit'], [one: MessageKey, other: MessageKey]> = {
      d: ['periodOneDay', 'periodDays'],
      wk: ['periodOneWeek', 'periodWeeks'],
      mo: ['periodOneMonth', 'periodMonths'],
    };
    return this.text(keys[unit][from === 1 && to === 1 ? 0 : 1], { count });
  }
}

function filled(lines: ReasonLine[]): Reason {
  const origins = lines.flatMap(({ origin }) => (origin === 'info' ? [] : [origin]));
  return { kind: 'filled', origins: [...new Set(origins)], lines };
}
