import { type SeasonRow } from '../../features/season-draft';
import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of a garden's season draft, one per garden. It exists only while it has rows,
 * which are stored as the domain shape in ID order.
 */
export interface SeasonDraftRecord {
  gardenId: HortinisUuid;
  rows: SeasonRow[];
  /** Local day of the last change, `YYYY-MM-DD`. */
  changedOn: string;
  /** ID of the last run applied and not undone. */
  lastRun?: HortinisUuid;
}
