import { type HortinisUuid } from '../utils/uuid-v7';

/**
 * An axis-aligned rectangle on the garden plan, in metres: `x` and `y` from the garden's
 * top-left corner, `width` left to right and `length` top to bottom.
 */
export interface Rectangle {
  x: number;
  y: number;
  width: number;
  length: number;
}

/** How much sun a space gets, as the gardener says. Hortinis defines none of the levels. */
export type SpaceSun = 'full-sun' | 'partial-shade' | 'shade';

export interface Space {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  name: string;
  /** Missing while the space is not on the plan; it still works on the walk. */
  rectangle?: Rectangle;
  /** Missing while the gardener has not said. */
  sun?: SpaceSun;
}

export interface CreateSpaceInput {
  name: string;
}
