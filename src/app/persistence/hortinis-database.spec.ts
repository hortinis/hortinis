import 'fake-indexeddb/auto';

import { HortinisDatabase } from './hortinis-database';
import { type HortinisUuid } from '../utils/uuid-v7';

describe('HortinisDatabase', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-database-${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('creates the application database', async () => {
    await database.open();

    expect(database.verno).toBe(1);
    expect(database.tables.map((table) => table.name).sort()).toEqual([
      'activity',
      'appPreference',
      'catalogImages',
      'catalogRecords',
      'catalogState',
      'cropProject',
      'dismissal',
      'forecast',
      'garden',
      'planting',
      'precaution',
      'seasonDraft',
      'space',
      'suggestion',
      'task',
      'walkPreference',
    ]);
  });

  it('rolls back writes when a transaction fails', async () => {
    const id = 'garden' as HortinisUuid;

    await expect(
      database.transaction('rw', database.garden, database.space, async () => {
        await database.garden.add({ id, name: 'Kitchen garden', enabled: true });
        await database.space.add({ id: 'space' as HortinisUuid, gardenId: id, name: 'Bed' });
        throw new Error('Force transaction rollback');
      }),
    ).rejects.toThrow('Force transaction rollback');

    await expect(database.garden.count()).resolves.toBe(0);
    await expect(database.space.count()).resolves.toBe(0);
  });
});
