import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { HortinisDatabase } from '../persistence/hortinis-database';
import { GardenService } from '../features/garden/garden-service';
import { SpaceService } from '../features/space/space-service';
import { destinations } from './routing';

describe('routing', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-routing-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('lists Garden walk, Tasks, Plan, Activity history, Gardens and the catalog preview', () => {
    expect(destinations.map(({ path, label, icon }) => [path, label, icon])).toEqual([
      ['/walk', 'gardenWalk', 'hortinis:walk'],
      ['/tasks', 'tasks', 'hortinis:tasks'],
      ['/plan', 'plan', 'hortinis:plan'],
      ['/history', 'activityHistory', 'hortinis:history'],
      ['/gardens', 'gardens', 'hortinis:gardens'],
      ['/catalog-preview', 'catalogPreview', 'hortinis:book'],
    ]);
  });

  it.each(['/', '/home', '/schedule', '/no/such/page'])('sends %s to the walk', async (url) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);

    expect(TestBed.inject(Router).url).toBe('/walk');
  });

  describe('Tasks, Plan and Activity history URLs', () => {
    let harness: RouterTestingHarness | undefined;

    afterEach(() => {
      harness?.fixture.destroy();
      harness = undefined;
    });

    async function open(url: string): Promise<string> {
      harness ??= await RouterTestingHarness.create();
      await harness.navigateByUrl(url);
      return TestBed.inject(Router).url;
    }

    it.each(['tasks', 'plan', 'history'])(
      'keeps /%s without a garden when there is none',
      async (page) => {
        expect(await open(`/${page}`)).toBe(`/${page}`);
      },
    );

    it.each(['tasks', 'plan', 'history'])('resolves /%s to the current garden', async (page) => {
      const gardens = TestBed.inject(GardenService);
      await gardens.createGarden({ name: 'Home' });
      const allotment = await gardens.createGarden({ name: 'Allotment' });
      await TestBed.inject(SpaceService).setCurrentGarden(allotment.id);

      expect(await open(`/${page}`)).toBe(`/${page}/${allotment.id}`);
    });

    it.each(['tasks', 'plan', 'history'])(
      'stores a valid garden of /%s as the current garden',
      async (page) => {
        const gardens = TestBed.inject(GardenService);
        await gardens.createGarden({ name: 'Home' });
        const allotment = await gardens.createGarden({ name: 'Allotment' });

        expect(await open(`/${page}/${allotment.id}`)).toBe(`/${page}/${allotment.id}`);
        expect((await database.appPreference.get('current-garden'))?.gardenId).toBe(allotment.id);
      },
    );

    it('redirects an unknown or deleted garden, extra segments and query parameters', async () => {
      const gardens = TestBed.inject(GardenService);
      const home = await gardens.createGarden({ name: 'Home' });
      const old = await gardens.createGarden({ name: 'Old plot' });
      await gardens.deleteGarden(old.id);
      await TestBed.inject(SpaceService).setCurrentGarden(home.id);

      expect(await open('/tasks/no-such-garden')).toBe(`/tasks/${home.id}`);
      expect(await open(`/history/${old.id}`)).toBe(`/history/${home.id}`);
      expect(await open(`/plan/${old.id}`)).toBe(`/plan/${home.id}`);
      expect(await open(`/tasks/${home.id}?gardenId=${old.id}`)).toBe(`/tasks/${home.id}`);
      expect(await open(`/tasks/${home.id}/extra`)).toBe(`/walk/${home.id}`);
    });
  });
});
