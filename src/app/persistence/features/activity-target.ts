import { type HortinisDatabase } from '../hortinis-database';
import { PlantingUnavailable } from './planting-persistence';
import { type PlantingRecord, toPlantName } from './planting-record';
import { GardenUnavailable, SpaceUnavailable } from './space-persistence';
import {
  type PlantingTargetDetails,
  type TargetDetails,
  type WorkTarget,
} from '../../features/activity';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The stored target fields of a task or activity. */
export interface TargetFields {
  spaceId?: HortinisUuid;
  plantingId?: HortinisUuid;
}

export function toWorkTarget({ spaceId, plantingId }: TargetFields): WorkTarget | undefined {
  if (plantingId) {
    return { kind: 'planting', plantingId };
  }
  return spaceId ? { kind: 'space', spaceId } : undefined;
}

export function toTargetFields(target: WorkTarget | undefined): TargetFields {
  if (!target) {
    return {};
  }
  return target.kind === 'space' ? { spaceId: target.spaceId } : { plantingId: target.plantingId };
}

export async function requireEnabledGarden(
  database: HortinisDatabase,
  gardenId: HortinisUuid,
): Promise<void> {
  if (!(await database.garden.get(gardenId))?.enabled) {
    throw new GardenUnavailable('Garden unavailable.');
  }
}

/**
 * Throws unless the target is a space or planting of the garden. New work refuses a cleared
 * planting; Undo and history editing still reach one. Call inside a transaction.
 */
export async function requireTarget(
  database: HortinisDatabase,
  gardenId: HortinisUuid,
  target: WorkTarget | undefined,
  refuseCleared = false,
): Promise<void> {
  if (
    target?.kind === 'space' &&
    (await database.space.get(target.spaceId))?.gardenId !== gardenId
  ) {
    throw new SpaceUnavailable('Space unavailable.');
  }
  const planting = target?.kind === 'planting' && (await database.planting.get(target.plantingId));
  if (
    planting !== false &&
    (planting?.gardenId !== gardenId || (refuseCleared && planting.clearedOn))
  ) {
    throw new PlantingUnavailable('Planting unavailable.');
  }
}

/** Reads a garden's spaces and plantings to name the targets of its tasks and activities. */
export async function targetNames(database: HortinisDatabase, gardenId: HortinisUuid) {
  const [spaces, plantings] = await Promise.all([
    database.space.where('gardenId').equals(gardenId).toArray(),
    database.planting.where('gardenId').equals(gardenId).toArray(),
  ]);
  const spaceNames = new Map(spaces.map(({ id, name }) => [id, name]));
  const plantingRecords = new Map(plantings.map((record) => [record.id, record]));

  const plantingDetails = (record: PlantingRecord): PlantingTargetDetails => {
    const details: PlantingTargetDetails = {
      kind: 'planting',
      plantingId: record.id,
      spaceId: record.spaceId,
      spaceName: spaceNames.get(record.spaceId) ?? '',
      crop: toPlantName(record.crop),
    };
    if (record.variety) {
      details.variety = toPlantName(record.variety);
    }
    return details;
  };

  const details = (fields: TargetFields): TargetDetails | undefined => {
    const target = toWorkTarget(fields);
    if (target?.kind === 'space') {
      const spaceName = spaceNames.get(target.spaceId);
      return spaceName === undefined
        ? undefined
        : { kind: 'space', spaceId: target.spaceId, spaceName };
    }
    const record = target && plantingRecords.get(target.plantingId);
    return record && plantingDetails(record);
  };

  return { plantings, details, plantingDetails };
}
