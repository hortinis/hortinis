import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { Location } from '@angular/common';
import { NavigationEnd, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { keepFocusInfo } from '../../utils/routing';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { GardenService } from '../garden/garden-service';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { WalkNavigation } from './walk-navigation';

describe('Walk', () => {
  let database: HortinisDatabase;
  let harness: RouterTestingHarness;
  let gardens: GardenService;
  let spaces: SpaceService;
  const wide = signal(false);

  const body = () => document.body;
  const text = (selector: string) => body().querySelector(selector)?.textContent?.trim() ?? '';
  const button = (name: string) =>
    Array.from(body().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => element.textContent?.trim().replace(/\s+/g, ' ') === name,
    );
  const url = () => TestBed.inject(Router).url;

  /** Waits for live queries and navigation to settle until `check` passes. */
  async function until(check: () => boolean, description: string): Promise<void> {
    for (let attempt = 0; attempt < 100 && !check(); attempt++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(check(), description).toBe(true);
  }

  async function open(path: string): Promise<void> {
    harness ??= await RouterTestingHarness.create();
    await harness.navigateByUrl(path);
  }

  async function space(garden: Garden, name: string): Promise<Space> {
    const result = await spaces.createSpace(garden.id, { name });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  async function lastSpace(garden: Garden): Promise<string | undefined> {
    return (await database.walkPreference.get(garden.id))?.spaceId;
  }

  beforeEach(() => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-walk-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: Device, useValue: { wide } },
        { provide: CLOCK, useValue: fixedClock(new Date('2026-12-04T09:00:00Z')) },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
    gardens = TestBed.inject(GardenService);
    spaces = TestBed.inject(SpaceService);
  });

  afterEach(async () => {
    harness?.fixture.destroy();
    harness = undefined!;
    database.close();
    await database.delete();
  });

  it('invites the gardener to create a first garden, which becomes current', async () => {
    let created: Garden | undefined;
    vi.spyOn(TestBed.inject(CreateGardenHandler), 'createGarden').mockImplementation(async () => {
      created = await gardens.createGarden({ name: 'Kitchen garden' });
      return created;
    });
    await open('/walk');
    await until(() => text('.empty h2') === 'Create your first garden', 'no-garden state');
    expect(text('.walk hortinis-garden-switcher')).toBe('');

    button('Create a garden')!.click();

    await until(() => text('.empty h2') === 'Set up a space', 'new garden opened');
    expect(url()).toBe(`/walk/${created!.id}`);
    expect((await database.appPreference.get('current-garden'))?.gardenId).toBe(created!.id);
  });

  it('sets up the first space of an empty garden', async () => {
    const garden = await gardens.createGarden({ name: 'Orchard' });
    await open('/walk');

    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');
    expect(url()).toBe(`/walk/${garden.id}`);
    expect(text('.empty__examples')).toBe(
      'Names like “Raised bed 1”, “Patio pot” or “Greenhouse”.',
    );
    expect(button('Add a space')).toBeDefined();
    expect(text('.walk hortinis-garden-switcher .name')).toBe('Orchard');
  });

  it('adds a space from the empty state and opens it', async () => {
    const garden = await gardens.createGarden({ name: 'Orchard' });
    await open('/walk');
    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');

    button('Add a space')!.click();
    await until(() => body().querySelector('hortinis-add-space h2') !== null, 'dialog open');
    await TestBed.inject(ApplicationRef).whenStable();
    const input = body().querySelector<HTMLInputElement>('hortinis-add-space input')!;
    input.value = 'Apple row';
    input.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    body().querySelector<HTMLButtonElement>('hortinis-add-space button[type="submit"]')!.click();

    await until(() => text('.space__name') === 'Apple row', 'new space opened');
    const [created] = await TestBed.inject(SpacePersistence).listSpaces(garden.id);
    expect(url()).toBe(`/walk/${garden.id}/${created!.id}`);
    expect(await lastSpace(garden)).toBe(created!.id);
    await until(
      () => document.activeElement === body().querySelector('.space__name'),
      'focus on the space name',
    );
  });

  it('offers Add a space instead of Next space with one space', async () => {
    const garden = await gardens.createGarden({ name: 'Balcony pots' });
    const bag = await space(garden, 'Tomato grow bag');
    await open('/walk');

    await until(() => text('.space__name') === 'Tomato grow bag', 'space view');
    expect(url()).toBe(`/walk/${garden.id}/${bag.id}`);
    expect(text('.space__position')).toBe('Space 1 of 1');
    expect(text('.space__empty')).toBe('No plantings in this space yet.');
    expect(body().querySelector('.next')).toBeNull();
    expect(button('Add a space')).toBeDefined();
    expect(button('Spaces')?.disabled).toBe(false);
  });

  it('opens the remembered space and walks to the next one, wrapping to the first', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(garden, 'Greenhouse');
    const bed = await space(garden, 'Raised bed 2');
    const spiral = await space(garden, 'Herb spiral');
    await spaces.setLastSpace(garden.id, bed.id);
    await open('/walk');

    await until(() => text('.space__name') === 'Raised bed 2', 'remembered space');
    expect(text('.space__position')).toBe('Space 2 of 3');
    const next = () => body().querySelector<HTMLButtonElement>('.next')!;
    expect(next().getAttribute('aria-label')).toBe('Next space: Herb spiral');

    next().click();
    await until(() => text('.space__name') === 'Herb spiral', 'third space');
    expect(url()).toBe(`/walk/${garden.id}/${spiral.id}`);
    expect(await lastSpace(garden)).toBe(spiral.id);
    expect(document.activeElement).toBe(body().querySelector('.space__name'));
    expect(next().getAttribute('aria-label')).toBe('Next space: Greenhouse');

    next().click();
    await until(() => text('.space__position') === 'Space 1 of 3', 'wrapped to the first');
    expect(await lastSpace(garden)).toBe(greenhouse.id);
  });

  it('chooses a space from the bottom sheet', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(garden, 'Greenhouse');
    const bed = await space(garden, 'Raised bed 2');
    await open('/walk');
    await until(() => text('.space__name') === 'Greenhouse', 'first space');

    button('Spaces')!.click();
    await until(() => body().querySelector('hortinis-space-chooser') !== null, 'sheet open');
    expect(text('hortinis-space-chooser .subtitle')).toBe('Riverside allotment · 2 spaces');

    // The open sheet follows the live list.
    await space(garden, 'Herb spiral');
    await until(
      () => text('hortinis-space-chooser .subtitle') === 'Riverside allotment · 3 spaces',
      'sheet follows the list',
    );
    expect(
      body().querySelector('hortinis-space-chooser [aria-current="true"]')?.textContent,
    ).toContain('Greenhouse');

    Array.from(body().querySelectorAll<HTMLButtonElement>('hortinis-space-chooser .option'))
      .find((option) => option.textContent?.includes('Raised bed 2'))!
      .click();

    await until(() => text('.space__name') === 'Raised bed 2', 'chosen space');
    expect(await lastSpace(garden)).toBe(bed.id);
    await until(
      () => document.activeElement === body().querySelector('.space__name'),
      'focus on the space name',
    );
  });

  it('chooses a space from the desktop list', async () => {
    wide.set(true);
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(garden, 'Greenhouse');
    const bed = await space(garden, 'Raised bed 2');
    await open('/walk');
    await until(() => text('.space__name') === 'Greenhouse', 'first space');

    const options = () => Array.from(body().querySelectorAll<HTMLElement>('mat-list-option'));
    expect(
      options().map((option) =>
        Array.from(option.querySelectorAll('.option__number, .option__name'), (part) =>
          part.textContent?.trim(),
        ).join(' '),
      ),
    ).toEqual(['1 Greenhouse', '2 Raised bed 2']);
    expect(body().querySelector('.space .next')).not.toBeNull();

    options()[1]!.click();

    await until(() => text('.space__name') === 'Raised bed 2', 'chosen space');
    expect(await lastSpace(garden)).toBe(bed.id);
  });

  it('keeps each garden on its own stop after switching gardens and back', async () => {
    const allotment = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(allotment, 'Greenhouse');
    const bed = await space(allotment, 'Raised bed 2');
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    await space(balcony, 'Window box');
    const bag = await space(balcony, 'Tomato grow bag');
    await spaces.setLastSpace(allotment.id, bed.id);
    await spaces.setLastSpace(balcony.id, bag.id);
    await spaces.setCurrentGarden(allotment.id);
    await open('/walk');
    await until(() => text('.space__name') === 'Raised bed 2', 'allotment stop');

    await open(`/walk/${balcony.id}`);
    await until(() => text('.space__name') === 'Tomato grow bag', 'balcony stop');
    expect((await database.appPreference.get('current-garden'))?.gardenId).toBe(balcony.id);

    await open('/walk');
    await until(() => text('.space__name') === 'Tomato grow bag', 'current garden kept');

    await open(`/walk/${allotment.id}`);
    await until(() => text('.space__name') === 'Raised bed 2', 'allotment stop again');
    expect(url()).toBe(`/walk/${allotment.id}/${bed.id}`);
  });

  it('falls back to the first space when the remembered one is gone', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(garden, 'Greenhouse');
    await space(garden, 'Raised bed 2');
    await database.walkPreference.put({
      gardenId: garden.id,
      spaceId: 'gone' as HortinisUuid,
    });
    await open('/walk');

    await until(() => text('.space__name') === 'Greenhouse', 'first space');
    expect(url()).toBe(`/walk/${garden.id}/${greenhouse.id}`);
  });

  it('redirects a URL naming a space of another garden', async () => {
    const allotment = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(allotment, 'Greenhouse');
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    const bag = await space(balcony, 'Tomato grow bag');
    await open(`/walk/${allotment.id}/${bag.id}`);

    await until(() => text('.space__name') === 'Greenhouse', 'first allotment space');
    expect(url()).toBe(`/walk/${allotment.id}/${greenhouse.id}`);
  });

  it('falls back to the next enabled garden when the current one is deleted', async () => {
    const allotment = await gardens.createGarden({ name: 'Riverside allotment' });
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    await space(balcony, 'Window box');
    await spaces.setCurrentGarden(allotment.id);
    await gardens.deleteGarden(allotment.id);
    await open(`/walk/${allotment.id}`);

    await until(() => text('.space__name') === 'Window box', 'next enabled garden');
    expect(url()).toContain(`/walk/${balcony.id}/`);
    expect(text('.walk hortinis-garden-switcher .name')).toBe('Balcony pots');
  });

  it('leaves the skeleton when another tab adds a space or deletes the garden', async () => {
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    await open(`/walk/${orchard.id}`);
    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');

    const row = await space(orchard, 'Apple row');
    await until(() => text('.space__name') === 'Apple row', 'added space opened');
    expect(url()).toBe(`/walk/${orchard.id}/${row.id}`);

    await gardens.deleteGarden(orchard.id);
    await until(() => text('.empty h2') === 'Set up a space', 'next garden opened');
    expect(url()).toBe(`/walk/${balcony.id}`);

    await gardens.deleteGarden(balcony.id);
    await until(() => text('.empty h2') === 'Create your first garden', 'no garden left');
    expect(url()).toBe('/walk');
  });

  it('stays in the URL garden when another tab switched the current garden', async () => {
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const balcony = await gardens.createGarden({ name: 'Balcony pots' });
    await open(`/walk/${orchard.id}`);
    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');

    // Another tab adds a space here, then switches to the other garden.
    await spaces.setCurrentGarden(balcony.id);
    const row = await space(orchard, 'Apple row');

    await until(() => text('.space__name') === 'Apple row', 'added space opened');
    expect(url()).toBe(`/walk/${orchard.id}/${row.id}`);
  });

  it('drops query parameters added to the current walk URL', async () => {
    const garden = await gardens.createGarden({ name: 'Orchard' });
    await open(`/walk/${garden.id}`);
    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');

    await open(`/walk/${garden.id}?spaceId=abc`);

    await until(() => url() === `/walk/${garden.id}`, 'query parameters dropped');
    expect(text('.empty h2')).toBe('Set up a space');
  });

  it('drops matrix parameters that look like walk IDs', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(garden, 'Greenhouse');
    const bed = await space(garden, 'Raised bed 2');
    await open(`/walk/${garden.id}/${greenhouse.id};spaceId=${bed.id}`);

    await until(() => text('.space__name') === 'Greenhouse', 'URL space shown');
    expect(url()).toBe(`/walk/${garden.id}/${greenhouse.id}`);
  });

  it('moves focus to a chosen space only after navigating to it', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(garden, 'Greenhouse');
    const bed = await space(garden, 'Raised bed 2');
    const spiral = await space(garden, 'Herb spiral');
    await open(`/walk/${garden.id}/${greenhouse.id}`);
    await until(() => text('.space__name') === 'Greenhouse', 'first space');
    const name = () => body().querySelector('.space__name');

    // Choosing the space already shown focuses it at once and leaves nothing pending.
    button('Spaces')!.click();
    await until(() => body().querySelector('hortinis-space-chooser') !== null, 'sheet open');
    body().querySelector<HTMLButtonElement>('hortinis-space-chooser [aria-current]')!.click();
    await until(() => document.activeElement === name(), 'current space focused');

    // A navigation that does not happen leaves nothing pending either.
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValueOnce(false);
    body().querySelector<HTMLButtonElement>('.next')!.click();
    await harness.fixture.whenStable();
    (document.activeElement as HTMLElement | null)?.blur();

    // Later navigations that keep focus, such as the stale-URL correction, must not pick it up.
    const keepFocus = async (spaceId: string) =>
      TestBed.inject(Router).navigate(['/walk', garden.id, spaceId], { info: keepFocusInfo });
    await keepFocus(spiral.id);
    await until(() => text('.space__name') === 'Herb spiral', 'third space');
    await keepFocus(bed.id);
    await until(() => text('.space__name') === 'Raised bed 2', 'second space');
    await harness.fixture.whenStable();
    expect(document.activeElement).not.toBe(name());
    await keepFocus(greenhouse.id);
    await until(() => text('.space__name') === 'Greenhouse', 'first space again');
    await harness.fixture.whenStable();
    expect(document.activeElement).not.toBe(name());
  });

  it('ignores query parameters that look like walk IDs', async () => {
    const garden = await gardens.createGarden({ name: 'Orchard' });
    await open(`/walk/${garden.id}?spaceId=abc&gardenId=xyz`);

    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');
    expect(url()).toBe(`/walk/${garden.id}`);
  });

  it('shows the gardens read error and recovers, even when the guard could not read', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(garden, 'Greenhouse');
    vi.spyOn(TestBed.inject(WalkNavigation), 'resolve').mockRejectedValueOnce(
      new Error('Read failed.'),
    );
    const persistence = TestBed.inject(GardenPersistence);
    const listGardens = persistence.listEnabledGardens.bind(persistence);
    let failing = true;
    vi.spyOn(persistence, 'listEnabledGardens').mockImplementation(async () => {
      if (failing) throw new Error('Read failed.');
      return listGardens();
    });
    await open('/walk');

    await until(() => text('.empty h2') === 'Could not load gardens.', 'error state');
    expect(url()).toBe('/walk');
    expect(body().querySelector('mat-sidenav hortinis-garden-switcher')).toBeNull();

    failing = false;
    button('Try again')!.click();
    await until(() => text('.space__name') === 'Greenhouse', 'loaded again');
  });

  it('leaves the walk with one Back after adding the first space', async () => {
    const garden = await gardens.createGarden({ name: 'Orchard' });
    await open('/gardens');
    await open(`/walk/${garden.id}`);
    await until(() => text('.empty h2') === 'Set up a space', 'no-spaces state');
    let navigations = 0;
    const subscription = TestBed.inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationEnd) navigations++;
    });

    button('Add a space')!.click();
    await until(() => body().querySelector('hortinis-add-space h2') !== null, 'dialog open');
    await TestBed.inject(ApplicationRef).whenStable();
    const input = body().querySelector<HTMLInputElement>('hortinis-add-space input')!;
    input.value = 'Greenhouse';
    input.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    body().querySelector<HTMLButtonElement>('hortinis-add-space button[type="submit"]')!.click();
    await until(() => text('.space__name') === 'Greenhouse', 'first space opened');
    await harness.fixture.whenStable();
    subscription.unsubscribe();
    expect(navigations).toBe(1);

    // The empty-state entry was replaced, so one Back leaves the walk.
    const location = TestBed.inject(Location);
    location.back();
    await until(() => location.path() === '/gardens', 'walk left in one Back');
  });

  it('leaves the walk with one Back after creating the first garden', async () => {
    vi.spyOn(TestBed.inject(CreateGardenHandler), 'createGarden').mockImplementation(async () =>
      gardens.createGarden({ name: 'Kitchen garden' }),
    );
    await open('/gardens');
    await open('/walk');
    await until(() => text('.empty h2') === 'Create your first garden', 'no-garden state');
    let navigations = 0;
    const subscription = TestBed.inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationEnd) navigations++;
    });

    button('Create a garden')!.click();
    await until(() => text('.empty h2') === 'Set up a space', 'new garden opened');
    await harness.fixture.whenStable();
    subscription.unsubscribe();
    expect(navigations).toBe(1);

    // The empty-state entry was replaced, so one Back leaves the walk.
    const location = TestBed.inject(Location);
    location.back();
    await until(() => location.path() === '/gardens', 'walk left in one Back');
  });

  it('shows an error with Try again when correcting a stale URL fails', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    const greenhouse = await space(garden, 'Greenhouse');
    const navigation = TestBed.inject(WalkNavigation);
    const resolve = navigation.resolve.bind(navigation);
    let failing = true;
    vi.spyOn(navigation, 'resolve').mockImplementation(async (...ids) => {
      if (failing) throw new Error('Storing the preference failed.');
      return resolve(...ids);
    });
    await open('/walk');

    await until(() => text('.empty h2') === 'Could not open this garden walk.', 'error state');
    expect(button('Try again')).toBeDefined();

    failing = false;
    button('Try again')!.click();
    await until(() => text('.space__name') === 'Greenhouse', 'corrected');
    expect(url()).toBe(`/walk/${garden.id}/${greenhouse.id}`);
  });

  it('clears a failed correction when the gardener opens another walk URL', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(garden, 'Greenhouse');
    const navigation = TestBed.inject(WalkNavigation);
    const resolve = navigation.resolve.bind(navigation);
    let failing = true;
    vi.spyOn(navigation, 'resolve').mockImplementation(async (...ids) => {
      if (failing) throw new Error('Storing the preference failed.');
      return resolve(...ids);
    });
    await open('/walk');
    await until(() => text('.empty h2') === 'Could not open this garden walk.', 'error state');

    failing = false;
    await open(`/walk/${garden.id}`);

    await until(() => text('.space__name') === 'Greenhouse', 'walk opened without Try again');
  });

  it('opens the first garden created from the drawer and leaves with one Back', async () => {
    let created: Garden | undefined;
    vi.spyOn(TestBed.inject(CreateGardenHandler), 'createGarden').mockImplementation(async () => {
      created = await gardens.createGarden({ name: 'Kitchen garden' });
      return created;
    });
    await open('/gardens');
    await open('/walk');
    await until(() => text('.empty h2') === 'Create your first garden', 'no-garden state');

    body().querySelector<HTMLButtonElement>('.bar button')!.click();
    await until(
      () => body().querySelector('mat-sidenav.mat-drawer-opened') !== null,
      'drawer open',
    );
    body().querySelector<HTMLButtonElement>('mat-sidenav hortinis-garden-switcher button')!.click();
    const createItem = () =>
      Array.from(body().querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item')).find((item) =>
        item.textContent?.includes('Create a garden'),
      );
    await until(() => createItem() !== undefined, 'switcher menu open');
    createItem()!.click();

    await until(() => text('.empty h2') === 'Set up a space', 'new garden opened');
    expect(url()).toBe(`/walk/${created!.id}`);
    await until(
      () => document.activeElement === body().querySelector('main h1'),
      'focus on the page heading',
    );
    const location = TestBed.inject(Location);
    location.back();
    await until(() => location.path() === '/gardens', 'walk left in one Back');
  });

  it('shows a load error and loads again on Try again', async () => {
    const garden = await gardens.createGarden({ name: 'Riverside allotment' });
    await space(garden, 'Greenhouse');
    const persistence = TestBed.inject(SpacePersistence);
    const listSpaces = persistence.listSpaces.bind(persistence);
    let failing = false;
    vi.spyOn(persistence, 'listSpaces').mockImplementation(async (id) => {
      if (failing) throw new Error('Read failed.');
      return listSpaces(id);
    });
    await open('/walk');
    await until(() => text('.space__name') === 'Greenhouse', 'space view');

    failing = true;
    await space(garden, 'Herb spiral');
    await until(() => text('.empty h2') === 'Could not load the spaces.', 'error state');
    expect(body().querySelector('[role="alert"]')).not.toBeNull();

    failing = false;
    button('Try again')!.click();
    await until(() => text('.space__name') === 'Greenhouse', 'loaded again');
  });
});
