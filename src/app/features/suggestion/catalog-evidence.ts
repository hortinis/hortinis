import {
  computed,
  inject,
  linkedSignal,
  resource,
  type ResourceRef,
  type ResourceStatus,
  Service,
  type Signal,
  untracked,
} from '@angular/core';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Guide } from '../guide';
import { growingGuide, guidePredicates } from '../guide/guide.rule';
import { type PlantName } from '../planting';
import { type PlanningFacts, type SeasonFacts, type SeasonRow } from '../season-draft';
import { planningFacts, planningPredicates } from '../season/planning-evidence.rule';
import {
  catalogSpacings,
  catalogYields,
  defaultSpacings,
  seasonPredicates,
} from '../season/season-evidence.rule';
import {
  catalogWindows,
  geographicContextIds,
  isShownRule,
  ruleReferenceIds,
} from '../plan/catalog-windows.rule';
import {
  type CatalogEvidence,
  type CatalogWindows,
  type EvidenceItem,
  type EvidencePredicate,
  type SowingTimings,
  type SubjectFacts,
} from '../suggestion';
import {
  broaderCropId,
  type CatalogRecord,
  evidenceItems,
  evidenceSubjects,
  type EvidenceSubject,
  factReferenceIds,
  frostPredicates,
  sameEvidencePlanting,
  sourceIdOf,
  sowingPredicates,
  type SubjectRecords,
  wateringEvidence,
  wateringPredicates,
} from './catalog-evidence.rule';

/** The crop and variety of a planting, the only planting fields evidence depends on. */
export interface EvidencePlanting {
  crop: PlantName;
  variety?: PlantName;
}

/** The active catalog snapshot: its ID and its release. */
export interface CatalogSnapshotRef {
  id: string;
  release: string;
}

/** Reads some facts of a snapshot; `undefined` when it is no longer active. */
export type FactsLoader = (snapshot: CatalogSnapshotRef) => Promise<SubjectFacts | undefined>;

/** The active snapshot and its facts, both live. */
export interface LiveFacts {
  /** The active snapshot; `null` with no catalog. */
  readonly snapshot: ResourceRef<CatalogSnapshotRef | null | undefined>;
  /** Its facts, read once per snapshot ID (ADR-0024); `null` with no catalog. */
  readonly facts: ResourceRef<SubjectFacts | null | undefined>;
}

/** The season facts last read, with the snapshot and the rows they were read for. */
interface LoadedSeason {
  /** Missing with no catalog. */
  snapshotId: string | undefined;
  rows: ReadonlyMap<HortinisUuid, { row: SeasonRow; facts: SeasonFacts }>;
}

/**
 * A live read combined with the active snapshot's facts. It has the calls of a resource that
 * views use; `status` is `resolved` once both are read, even when the value is `undefined`.
 */
export interface FactsRead<T> {
  readonly value: Signal<T | undefined>;
  readonly status: Signal<ResourceStatus>;
  readonly error: Signal<Error | undefined>;
  hasValue(): boolean;
  /** Reads again what failed. */
  reload(): void;
}

/**
 * Combines a live read with the active snapshot's facts once both are read, for `today`. A
 * catalog change shows the read as loading until the new facts are read.
 */
export function withFacts<I, T>(
  live: ResourceRef<I | undefined>,
  catalog: LiveFacts,
  today: Signal<LocalDate>,
  derive: (inputs: I, facts: SubjectFacts | null, today: LocalDate) => T | undefined,
): FactsRead<T> {
  const facts = computed(() => {
    const value = catalog.facts.hasValue() ? catalog.facts.value() : undefined;
    return catalog.facts.status() === 'resolved' && value !== undefined ? { value } : undefined;
  });
  const status = computed<ResourceStatus>(() => {
    if (live.error() || catalog.snapshot.error() || catalog.facts.error()) {
      return 'error';
    }
    if (live.status() === 'idle') {
      return 'idle';
    }
    return live.status() === 'resolved' && facts() ? 'resolved' : 'loading';
  });
  const value = computed(() => {
    const read = facts();
    return status() === 'resolved' && live.hasValue() && read
      ? derive(live.value() as I, read.value, today())
      : undefined;
  });
  return {
    value,
    status,
    error: computed(() => live.error() ?? catalog.snapshot.error() ?? catalog.facts.error()),
    hasValue: () => value() !== undefined,
    reload: () => {
      for (const read of [live, catalog.snapshot, catalog.facts]) {
        if (read.error()) {
          read.reload();
        }
      }
    },
  };
}

/**
 * The active snapshot, `undefined` until it is read. Equal by ID: a write to the catalog state
 * that keeps the same snapshot emits a new object but changes nothing.
 */
function activeSnapshot(
  snapshot: ResourceRef<CatalogSnapshotRef | null | undefined>,
): Signal<CatalogSnapshotRef | null | undefined> {
  return computed(() => (snapshot.hasValue() ? snapshot.value() : undefined), {
    equal: (a, b) => a === b || (!!a && !!b && a.id === b.id),
  });
}

/**
 * Watering evidence, sowing and planting windows, growing guides, season spacings and yields and
 * the facts of automatic planning from the active catalog snapshot, for a planting, a crop project or a season draft
 * (ADR-0025). The catalog only supplies what is read here; this service evaluates nothing in it.
 */
@Service()
export class CatalogEvidenceService {
  private readonly persistence = inject(CatalogPersistence);

  /**
   * Live evidence for a planting. The snapshot pointer is live; the evidence loads once per
   * snapshot and planting crop and variety (ADR-0024). Call in an injection context.
   */
  evidence(planting: () => EvidencePlanting | undefined): ResourceRef<CatalogEvidence | undefined> {
    // A live read emits a new planting object after unrelated writes; the same crop and
    // variety keep the evidence shown instead of reading it again.
    const current = computed(planting, { equal: sameEvidencePlanting });
    const snapshot = liveResource({
      query: async () => {
        const active = await this.persistence.activeSnapshot();
        return active ? { id: active.id, release: active.catalogVersion } : null;
      },
    });
    return resource({
      params: ({ chain }) => {
        const active = chain(snapshot);
        const shown = current();
        return shown && { active, crop: shown.crop, variety: shown.variety };
      },
      loader: async ({ params: { active, crop, variety } }) => {
        if (crop.source === 'own') {
          return { status: 'own-crop' };
        }
        return active
          ? ((await this.inSnapshot(active, { crop, variety })) ?? this.read({ crop, variety }))
          : { status: 'no-catalog' };
      },
    });
  }

  /**
   * A plain read for commands, such as the evidence copy saved with a response. A crop the
   * gardener named has no catalog guidance, whether or not a catalog is installed.
   */
  async read(planting: EvidencePlanting): Promise<CatalogEvidence> {
    if (planting.crop.source === 'own') {
      return { status: 'own-crop' };
    }
    for (;;) {
      const active = await this.persistence.activeSnapshot();
      if (!active) {
        return { status: 'no-catalog' };
      }
      const evidence = await this.inSnapshot(
        { id: active.id, release: active.catalogVersion },
        planting,
      );
      // `undefined` means another snapshot became active during the read: read it instead.
      if (evidence) {
        return evidence;
      }
    }
  }

  /**
   * Live catalog sowing and planting windows for a crop and variety, shown as written
   * (ADR-0025). They load once per snapshot and crop and variety. Call in an injection context.
   */
  windows(planting: () => EvidencePlanting | undefined): ResourceRef<CatalogWindows | undefined> {
    const current = computed(planting, { equal: sameEvidencePlanting });
    const snapshot = liveResource({ query: () => this.snapshot() });
    return resource({
      params: ({ chain }) => {
        const active = chain(snapshot);
        const shown = current();
        return shown && { active, crop: shown.crop, variety: shown.variety };
      },
      loader: async ({ params: { active, crop, variety } }) => {
        if (crop.source === 'own') {
          return { status: 'own-crop' };
        }
        return active
          ? ((await this.windowsIn(active, { crop, variety })) ??
              this.readWindows({ crop, variety }))
          : { status: 'no-catalog' };
      },
    });
  }

  /** A plain read of the catalog windows for a crop and variety. */
  async readWindows(planting: EvidencePlanting): Promise<CatalogWindows> {
    if (planting.crop.source === 'own') {
      return { status: 'own-crop' };
    }
    for (;;) {
      const active = await this.snapshot();
      if (!active) {
        return { status: 'no-catalog' };
      }
      const windows = await this.windowsIn(active, planting);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (windows) {
        return windows;
      }
    }
  }

  /**
   * Live catalog spacings and yields for the rows of a season draft, by row ID (ADR-0025). Only
   * a new row or one whose crop or variety changed is read; it is missing from the map until
   * then, while the others keep their facts. Another snapshot reads every row again. Call in an
   * injection context.
   */
  seasonFacts(
    rows: () => readonly SeasonRow[] | undefined,
  ): FactsRead<ReadonlyMap<HortinisUuid, SeasonFacts>> {
    const current = computed(rows, {
      equal: (a, b) =>
        a === b ||
        (!!a &&
          !!b &&
          a.length === b.length &&
          a.every((row, index) => row.id === b[index]?.id && sameEvidencePlanting(row, b[index]))),
    });
    const snapshot = liveResource({ query: () => this.snapshot() });
    const active = activeSnapshot(snapshot);
    const facts = resource({
      params: () => {
        const shown = current();
        const catalog = active();
        return shown && catalog !== undefined ? { catalog, rows: shown } : undefined;
      },
      loader: async ({ params: { catalog, rows } }): Promise<LoadedSeason | undefined> => {
        const before = untracked(loaded);
        const kept = before?.snapshotId === catalog?.id ? before?.rows : undefined;
        const read = new Map<HortinisUuid, { row: SeasonRow; facts: SeasonFacts }>();
        for (const row of rows) {
          const known = kept?.get(row.id);
          const found =
            known && sameEvidencePlanting(known.row, row)
              ? known.facts
              : await this.seasonFactsIn(catalog, row);
          // Another snapshot became active during the read: the live pointer starts a new one.
          if (!found) {
            return undefined;
          }
          read.set(row.id, { row, facts: found });
        }
        return { snapshotId: catalog?.id, rows: read };
      },
    });
    // The last facts read, kept while the resource loads others.
    const loaded = linkedSignal<LoadedSeason | undefined, LoadedSeason | undefined>({
      source: () => (facts.hasValue() ? facts.value() : undefined),
      computation: (next, previous) => next ?? previous?.value,
    });
    const value = computed(() => {
      const shown = current();
      const catalog = active();
      const last = loaded();
      if (!shown || catalog === undefined || !last || last.snapshotId !== catalog?.id) {
        return undefined;
      }
      return new Map(
        shown.flatMap((row) => {
          const known = last.rows.get(row.id);
          return known && sameEvidencePlanting(known.row, row)
            ? [[row.id, known.facts] as const]
            : [];
        }),
      );
    });
    return {
      value,
      status: computed(() => {
        if (snapshot.error()) {
          return 'error';
        }
        return facts.status() === 'idle' && current() ? 'loading' : facts.status();
      }),
      error: computed(() => snapshot.error() ?? facts.error()),
      hasValue: () => value() !== undefined,
      reload: () => {
        if (snapshot.error()) {
          snapshot.reload();
        } else {
          facts.reload();
        }
      },
    };
  }

  /** A plain read of the catalog spacings and yields for a crop and variety. */
  async readSeasonFacts(planting: EvidencePlanting): Promise<SeasonFacts> {
    for (;;) {
      const facts = await this.seasonFactsIn(await this.snapshot(), planting);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (facts) {
        return facts;
      }
    }
  }

  private async seasonFactsIn(
    snapshot: CatalogSnapshotRef | null | undefined,
    planting: EvidencePlanting,
  ): Promise<SeasonFacts | undefined> {
    if (planting.crop.source === 'own') {
      return { status: 'own-crop' };
    }
    if (!snapshot) {
      return { status: 'no-catalog' };
    }
    const subjects = await this.subjectChain(snapshot.id, planting, seasonPredicates);
    return (
      subjects && {
        status: 'facts',
        release: snapshot.release,
        spacings: catalogSpacings(subjects, snapshot.release),
        defaults: defaultSpacings(subjects, snapshot.release),
        yields: catalogYields(subjects, snapshot.release),
      }
    );
  }

  /**
   * What automatic planning reads for many crops, in the order given and all from one snapshot:
   * draft rows, plantings and crop projects alike. A plain read.
   */
  async readPlanningFacts(plantings: readonly EvidencePlanting[]): Promise<PlanningFacts[]> {
    for (;;) {
      const facts = await this.planningFactsIn(await this.snapshot(), plantings);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (facts) {
        return facts;
      }
    }
  }

  private async planningFactsIn(
    snapshot: CatalogSnapshotRef | null,
    plantings: readonly EvidencePlanting[],
  ): Promise<PlanningFacts[] | undefined> {
    const predicates = [...seasonPredicates, ...planningPredicates];
    const read = new Map<string, PlanningFacts>();
    const result: PlanningFacts[] = [];
    for (const planting of plantings) {
      if (planting.crop.source === 'own') {
        result.push({ status: 'own-crop' });
        continue;
      }
      if (!snapshot) {
        result.push({ status: 'no-catalog' });
        continue;
      }
      // The same crop often comes several times, as in last year's plantings.
      const key = evidenceSubjects(planting.crop, planting.variety)
        .map(({ subjectId }) => subjectId)
        .join(' ');
      let facts = read.get(key);
      if (!facts) {
        const subjects = await this.subjectChain(snapshot.id, planting, predicates);
        if (!subjects) {
          return undefined;
        }
        facts = planningFacts(subjects, snapshot.release);
        read.set(key, facts);
      }
      result.push(facts);
    }
    return result;
  }

  /**
   * The live growing guide of a crop and variety, shown as written (ADR-0025). It loads once
   * per snapshot and crop and variety. Call in an injection context.
   */
  guide(planting: () => EvidencePlanting): FactsRead<Guide> {
    const current = computed(planting, { equal: sameEvidencePlanting });
    const snapshot = liveResource({ query: () => this.snapshot() });
    const active = activeSnapshot(snapshot);
    const guide = resource({
      params: () => {
        const shown = active();
        return shown === undefined ? undefined : { active: shown, planting: current() };
      },
      loader: async ({ params: { active, planting } }) =>
        (await this.guideIn(active, planting)) ?? this.readGuide(planting),
    });
    return {
      value: computed(() => (guide.hasValue() ? guide.value() : undefined)),
      status: computed(() => {
        if (snapshot.error()) {
          return 'error';
        }
        return guide.status() === 'idle' ? 'loading' : guide.status();
      }),
      error: computed(() => snapshot.error() ?? guide.error()),
      hasValue: () => guide.hasValue(),
      reload: () => {
        if (snapshot.error()) {
          snapshot.reload();
        } else {
          guide.reload();
        }
      },
    };
  }

  /** A plain read of the growing guide of a crop and variety. */
  async readGuide(planting: EvidencePlanting): Promise<Guide> {
    for (;;) {
      const guide = await this.guideIn(await this.snapshot(), planting);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (guide) {
        return guide;
      }
    }
  }

  private async guideIn(
    snapshot: CatalogSnapshotRef | null | undefined,
    planting: EvidencePlanting,
  ): Promise<Guide | undefined> {
    if (planting.crop.source === 'own') {
      return { status: 'own-crop', ...(snapshot ? { release: snapshot.release } : {}) };
    }
    if (!snapshot) {
      return { status: 'no-catalog' };
    }
    const subjects = await this.subjectChain(snapshot.id, planting, guidePredicates);
    return subjects && growingGuide(subjects, planting.variety, snapshot.release);
  }

  private async windowsIn(
    snapshot: CatalogSnapshotRef,
    planting: EvidencePlanting,
  ): Promise<CatalogWindows | undefined> {
    const subjects = await this.subjectChain(snapshot.id, planting);
    if (!subjects) {
      return undefined;
    }
    const items = catalogWindows(subjects, snapshot.release);
    return items.length
      ? { status: 'windows', release: snapshot.release, items }
      : { status: 'no-windows', release: snapshot.release };
  }

  private async inSnapshot(
    snapshot: { id: string; release: string },
    planting: EvidencePlanting,
  ): Promise<CatalogEvidence | undefined> {
    const subjects = await this.subjectChain(snapshot.id, planting);
    if (!subjects) {
      return undefined;
    }
    const items = wateringEvidence(subjects, snapshot.release);
    return items.length
      ? { status: 'evidence', release: snapshot.release, items }
      : { status: 'no-guidance', release: snapshot.release };
  }

  /**
   * The records of a planting's catalog variety, crop and broader crop that are in the
   * snapshot, with what the facts of `predicates` refer to; `undefined` when the snapshot is
   * no longer active.
   */
  private async subjectChain(
    snapshotId: string,
    { crop, variety }: EvidencePlanting,
    predicates: readonly string[] = wateringPredicates,
  ): Promise<SubjectRecords[] | undefined> {
    const subjects: SubjectRecords[] = [];
    const queue: EvidenceSubject[] = evidenceSubjects(crop, variety);
    for (let next = queue.shift(); next; next = queue.shift()) {
      const records = await this.subjectRecords(snapshotId, next, predicates);
      if (records === undefined) {
        return undefined;
      }
      if (!records) {
        continue;
      }
      subjects.push(records);
      const broader = next.scope === 'crop' ? broaderCropId(records.subject) : undefined;
      if (broader) {
        queue.push({ scope: 'broader-crop', subjectId: broader });
      }
    }
    return subjects;
  }

  /**
   * The active snapshot and the facts `load` reads from it, both live; the facts load once
   * per snapshot ID (ADR-0024). Call in an injection context, such as a service field.
   */
  liveFacts(load: FactsLoader): LiveFacts {
    const snapshot = liveResource({ query: () => this.snapshot() });
    const active = activeSnapshot(snapshot);
    const facts = resource({
      params: () => {
        const current = active();
        return current === undefined ? undefined : { current };
      },
      loader: async ({ params: { current } }) =>
        current ? ((await load(current)) ?? undefined) : null,
    });
    return { snapshot, facts };
  }

  /** A plain read of the facts `load` reads from the active snapshot; `null` with no catalog. */
  async activeFacts(load: FactsLoader): Promise<SubjectFacts | null> {
    for (;;) {
      const active = await this.snapshot();
      if (!active) {
        return null;
      }
      const facts = await load(active);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (facts) {
        return facts;
      }
    }
  }

  /** The active snapshot's ID and release, or `null` with no catalog. A plain read. */
  async snapshot(): Promise<CatalogSnapshotRef | null> {
    const active = await this.persistence.activeSnapshot();
    return active ? { id: active.id, release: active.catalogVersion } : null;
  }

  /**
   * Every germination and time-to-harvest fact of a snapshot, in one read, by subject, with
   * each growing type's broader crop. `undefined` when the snapshot is no longer active. The
   * items carry the crop scope; a check sets the scope the planting gives each subject.
   */
  sowingTimings(snapshot: CatalogSnapshotRef): Promise<SowingTimings | undefined> {
    return this.subjectFacts(snapshot, sowingPredicates);
  }

  /**
   * Every `frost_sensitivity` fact of a snapshot, in one read, by subject, with each growing
   * type's broader crop, for the forecast's frost alert. `undefined` when the snapshot is no
   * longer active. The items carry the crop scope, as with `sowingTimings`.
   */
  frostFacts(snapshot: CatalogSnapshotRef): Promise<SubjectFacts | undefined> {
    return this.subjectFacts(snapshot, frostPredicates);
  }

  /** The shown facts of the given predicates of a snapshot by subject, in one read. */
  private subjectFacts(
    snapshot: CatalogSnapshotRef,
    predicates: readonly EvidencePredicate[],
  ): Promise<SubjectFacts | undefined> {
    return this.persistence.withSnapshot(snapshot.id, async (byKind, get) => {
      const [facts, concepts, names] = await Promise.all([
        byKind('plant-fact'),
        byKind('plant-concept'),
        byKind('localized-name'),
      ]);
      const broader = new Map<string, string>();
      for (const { record } of concepts) {
        const parent = broaderCropId(record);
        if (parent) {
          broader.set(record.id, parent);
        }
      }
      const selected = facts.filter(({ record }) =>
        predicates.includes(record['predicate'] as EvidencePredicate),
      );
      const related = new Map<string, CatalogRecord>();
      const load = async (id: string | undefined) => {
        const record = id === undefined ? undefined : (related.get(id) ?? (await get(id))?.record);
        if (id !== undefined && record) {
          related.set(id, record);
        }
        return record;
      };
      for (const { record } of selected) {
        for (const id of factReferenceIds(record)) {
          await load(sourceIdOf(await load(id)));
        }
      }
      const items = new Map<string, EvidenceItem[]>();
      for (const subjectId of new Set(selected.map(({ subjectId }) => subjectId))) {
        const subject = subjectId && (await get(subjectId))?.record;
        if (!subject) {
          continue;
        }
        const entries = [
          ...selected.filter((entry) => entry.subjectId === subjectId),
          ...names.filter((entry) => entry.subjectId === subjectId),
        ];
        const shown = evidenceItems(
          [{ scope: 'crop', subject, entries, related }],
          snapshot.release,
          predicates,
        );
        if (shown.length) {
          items.set(subject.id, shown);
        }
      }
      return { release: snapshot.release, items, broader };
    });
  }

  /**
   * One subject's records in one read: `null` when the subject is not in the snapshot,
   * `undefined` when the snapshot is no longer active.
   */
  private subjectRecords(
    snapshotId: string,
    { scope, subjectId }: EvidenceSubject,
    predicates: readonly string[],
  ): Promise<SubjectRecords | null | undefined> {
    return this.persistence.withSubject(snapshotId, subjectId, async (entries, get) => {
      const subject = (await get(subjectId))?.record;
      if (!subject) {
        return null;
      }
      const related = new Map<string, CatalogRecord>();
      const load = async (id: string | undefined) => {
        const record = id === undefined ? undefined : (related.get(id) ?? (await get(id))?.record);
        if (id !== undefined && record) {
          related.set(id, record);
        }
        return record;
      };
      for (const { kind, record } of entries) {
        if (kind === 'plant-fact' && predicates.includes(String(record['predicate']))) {
          for (const id of factReferenceIds(record)) {
            await load(sourceIdOf(await load(id)));
          }
          if (record['predicate'] === 'yield') {
            for (const id of geographicContextIds(related.get(String(record['contextId'])))) {
              await load(id);
            }
          }
        }
        if (isShownRule(kind, record)) {
          for (const id of ruleReferenceIds(record)) {
            await load(sourceIdOf(await load(id)));
          }
          for (const id of geographicContextIds(related.get(String(record['contextId'])))) {
            await load(id);
          }
        }
      }
      return { scope, subject, entries, related };
    });
  }
}
