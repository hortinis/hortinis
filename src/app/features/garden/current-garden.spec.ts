import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { SpaceService } from '../space/space-service';
import { CurrentGarden } from './current-garden';
import { GardenService } from './garden-service';

describe('CurrentGarden', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-current-garden-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  it('follows the stored garden and falls back to the first enabled garden', async () => {
    const gardens = TestBed.inject(GardenService);
    const spaces = TestBed.inject(SpaceService);
    const current = TestBed.inject(CurrentGarden);
    await settled(() => current.gardens.value()?.length === 0);
    expect(current.current()).toBeNull();

    const allotment = await gardens.createGarden({ name: 'Riverside allotment' });
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    await settled(() => current.current()?.id === allotment.id);

    await spaces.setCurrentGarden(orchard.id);
    await settled(() => current.current()?.id === orchard.id);

    await gardens.deleteGarden(orchard.id);
    await settled(() => current.current()?.id === allotment.id);

    await gardens.deleteGarden(allotment.id);
    await settled(() => current.current()?.id === balcony.id);
  });
});
