import { type HortinisUuid } from '../../utils/uuid-v7';

/** The last space visited in a garden's walk. */
export interface WalkPreferenceRecord {
  gardenId: HortinisUuid;
  spaceId: HortinisUuid;
}

/** The garden the application opens on. */
export interface AppPreferenceRecord {
  id: 'current-garden';
  gardenId: HortinisUuid;
}
