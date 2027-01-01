import { Inject, Injectable, InjectionToken } from '@angular/core';
import Dexie, { type Table } from 'dexie';
import type { ActivityRecord } from './features/activity-record';
import type { CropProjectRecord } from './features/crop-project-record';
import type { ForecastRecord, PrecautionRecord } from './features/forecast-record';
import type { GardenRecord } from './features/garden-record';
import type { PlantingRecord } from './features/planting-record';
import type { SeasonDraftRecord } from './features/season-draft-record';
import type { SpaceRecord } from './features/space-record';
import type { DismissalRecord, SuggestionRecord } from './features/suggestion-record';
import type { TaskRecord } from './features/task-record';
import type { AppPreferenceRecord, WalkPreferenceRecord } from './features/walk-preference-record';
import type {
  CatalogImage,
  CatalogSnapshotState,
  StoredCatalogEntry,
} from './catalog/catalog-records';

export const HORTINIS_DATABASE_NAME = new InjectionToken<string>('Hortinis database name', {
  providedIn: 'root',
  factory: () => 'hortinis',
});

// Dexie needs the database name in its constructor, which `@Service()` does not support.
// eslint-disable-next-line @angular-eslint/prefer-service-decorator
@Injectable({ providedIn: 'root' })
export class HortinisDatabase extends Dexie {
  readonly garden!: Table<GardenRecord, string>;
  readonly space!: Table<SpaceRecord, string>;
  readonly planting!: Table<PlantingRecord, string>;
  readonly task!: Table<TaskRecord, string>;
  readonly activity!: Table<ActivityRecord, string>;
  readonly suggestion!: Table<SuggestionRecord, string>;
  readonly dismissal!: Table<DismissalRecord, string>;
  readonly forecast!: Table<ForecastRecord, string>;
  readonly precaution!: Table<PrecautionRecord, string>;
  readonly cropProject!: Table<CropProjectRecord, string>;
  readonly seasonDraft!: Table<SeasonDraftRecord, string>;
  readonly walkPreference!: Table<WalkPreferenceRecord, string>;
  readonly appPreference!: Table<AppPreferenceRecord, AppPreferenceRecord['id']>;
  readonly catalogImages!: Table<CatalogImage, [string, string]>;
  readonly catalogRecords!: Table<StoredCatalogEntry, [string, string]>;
  readonly catalogState!: Table<CatalogSnapshotState, CatalogSnapshotState['id']>;

  // The constructor must pass the injected name to Dexie before the database is initialized.
  // eslint-disable-next-line @angular-eslint/prefer-inject
  constructor(@Inject(HORTINIS_DATABASE_NAME) databaseName: string) {
    super(databaseName);

    // Frozen at the first release: a schema change adds a version that keeps local data.
    this.version(1).stores({
      garden: 'id',
      space: 'id, gardenId',
      planting: 'id, gardenId, spaceId',
      task: 'id, gardenId, plantingId, suggestionId, precautionId',
      activity: 'id, gardenId, plantingId, taskId, suggestionId',
      suggestion: 'id, gardenId, plantingId',
      dismissal: 'id, gardenId, plantingId',
      forecast: 'gardenId',
      precaution: 'id, gardenId, plantingId, taskId',
      cropProject: 'id, gardenId, spaceId, plantingId',
      seasonDraft: 'gardenId',
      walkPreference: 'gardenId',
      appPreference: 'id',
      catalogRecords: '[snapshotId+id], snapshotId, [snapshotId+kind], [snapshotId+subjectId]',
      catalogState: 'id',
      catalogImages: '[snapshotId+sha256], snapshotId',
    });
  }
}
