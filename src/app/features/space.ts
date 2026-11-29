import { type HortinisUuid } from '../utils/uuid-v7';

export interface Space {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  name: string;
}

export interface CreateSpaceInput {
  name: string;
}
