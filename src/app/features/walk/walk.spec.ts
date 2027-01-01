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
import { type WorkTarget } from '../activity';
import { LogWorkHandler } from '../activity/log-work/log-work-handler';
import { type Planting } from '../planting';
import { PlantingDialogs } from '../planting/planting-dialogs';
import { PlantingService } from '../planting/planting-service';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { TaskService } from '../task/task-service';
import { CropProjectService } from '../plan/crop-project-service';
import { SuggestionService } from '../suggestion/suggestion-service';
import { MatSnackBar, type MatSnackBarDismiss } from '@angular/material/snack-bar';
import { from } from 'rxjs';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';

// The route loads the walk on demand. Loading it here keeps that time out of the first test.
import './walk';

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
    vi.restoreAllMocks();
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

  it('puts installing first on an iPhone without a garden, until the gardener goes on', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone) Version/26.1 Mobile/15E148 Safari/604.1',
    );
    await open('/walk');
    await until(() => text('.install h2') === 'Install Hortinis first', 'install steps');
    expect(text('.install > p')).toContain('Safari can delete your gardens');
    expect(body().querySelectorAll('.install li')).toHaveLength(3);
    expect(button('Create a garden')).toBeUndefined();

    button('Continue in Safari')!.click();
    await until(() => text('.empty h2') === 'Create your first garden', 'no-garden state');
    expect(document.activeElement).toBe(body().querySelector('.walk h1'));
    window.localStorage?.removeItem('hortinis.installHintClosed');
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
    await until(() => text('.no-plantings') === 'No plantings in this space yet.', 'empty space');
    expect(body().querySelector('.next')).toBeNull();
    expect(button('Add a space')).toBeDefined();
    expect(button('Spaces')?.disabled).toBe(false);
  });

  it('shows the forecast line above the space card and opens the form from it', async () => {
    const garden = await gardens.createGarden({ name: 'Balcony pots' });
    await space(garden, 'Tomato grow bag');
    await open('/walk');

    const line = () => body().querySelector<HTMLButtonElement>('hortinis-forecast-line button');
    await until(() => !!line(), 'line');
    expect(line()!.getAttribute('aria-label')).toBe(
      'No forecast. Enter forecast. Open the forecast',
    );
    expect(
      line()!
        .closest('hortinis-forecast-line')!
        .compareDocumentPosition(body().querySelector('.space')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    line()!.click();
    await until(() => text('mat-dialog-container h2') === 'Enter your forecast', 'form');
    expect(text('mat-dialog-container .intro')).toBe(
      'For Balcony pots. Copy the low and high from the weather source you trust.',
    );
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

  describe('space work', () => {
    let garden: Garden;
    let patio: Space;
    let herbs: Space;

    const card = () => body().querySelector<HTMLElement>('hortinis-space-work')!;
    const lines = (selector: string) =>
      Array.from(card().querySelectorAll(selector), (element) =>
        element.textContent!.replace(/\s+/g, ' ').trim(),
      );
    const snackBar = () =>
      text('mat-snack-bar-container .mat-mdc-snack-bar-label').replace(/\s+/g, ' ');
    const checkbox = (title: string) =>
      body().querySelector<HTMLInputElement>(`input[aria-label="Mark done: ${title}"]`)!;
    const labelled = (name: string) =>
      body().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    /** A phone planting row, named by its content: "Log work", the crop and its start. */
    const row = (name: string) =>
      Array.from(card().querySelectorAll<HTMLButtonElement>('.planting__main')).find((element) =>
        element.textContent!.replace(/\s+/g, ' ').trim().startsWith(`Log work ${name} `),
      )!;
    /** Whether a task's checkbox waits for its write. */
    const waiting = (title: string) => checkbox(title).getAttribute('aria-disabled') === 'true';
    const openTitles = async () =>
      (await TestBed.inject(TaskPersistence).listOpen(garden.id)).map(({ title }) => title);
    const undoButton = () =>
      body().querySelector<HTMLButtonElement>('mat-snack-bar-container button')!;
    const heading = (id: string) => card().querySelector(`#${id}`);

    /** Makes `complete` wait for `release`; the real write runs then, or a failure is returned. */
    function holdComplete(): {
      release: (outcome?: 'ok' | 'fail') => void;
    } {
      const service = TestBed.inject(TaskService);
      const complete = service.complete.bind(service);
      let release!: (outcome?: 'ok' | 'fail') => void;
      const held = new Promise<'ok' | 'fail' | undefined>((resolve) => (release = resolve));
      vi.spyOn(service, 'complete').mockImplementationOnce(async (gardenId, id) =>
        (await held) === 'fail'
          ? { ok: false, failure: 'task-unavailable' }
          : complete(gardenId, id),
      );
      return { release };
    }

    async function plant(where: Space, name: string, variety?: string): Promise<Planting> {
      const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
        spaceId: where.id,
        crop: { source: 'own', name },
        ...(variety ? { variety: { source: 'own', name: variety } } : {}),
        start: 'sown',
        date: '2026-11-12' as LocalDate,
      });
      if (!result.ok) throw new Error(result.failure);
      return result.value;
    }

    /** Adds an open task, created on an earlier day so that it can already be overdue. */
    async function task(title: string, due: string, target: WorkTarget): Promise<void> {
      await TestBed.inject(TaskPersistence).add(
        garden.id,
        generateUuidV7(),
        { title, due: due as LocalDate, target },
        '2026-11-01' as LocalDate,
      );
    }

    async function visit(where: Space): Promise<void> {
      await open(`/walk/${garden.id}/${where.id}`);
      await until(() => text('.space__name') === where.name, `${where.name} shown`);
    }

    beforeEach(async () => {
      garden = await gardens.createGarden({ name: 'Home' });
      patio = await space(garden, 'Patio container');
      herbs = await space(garden, 'Herb spiral');
    });

    it('shows the due tasks and plantings of the visited space only', async () => {
      const tomato = await plant(patio, 'Tomato', 'Sun Gold');
      await plant(patio, 'Basil');
      const otherBasil = await plant(herbs, 'Basil');
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await task('Stake tomatoes', '2026-12-02', { kind: 'planting', plantingId: tomato.id });
      await task('Repot', '2026-12-05', { kind: 'space', spaceId: patio.id });
      await task('Pinch out', '2026-12-04', { kind: 'planting', plantingId: otherBasil.id });

      await visit(patio);
      await until(() => lines('.planting').length === 2, 'plantings shown');
      expect(lines('.section__head h3')).toEqual(['Due here', 'Plantings']);
      expect(lines('.section__head span')).toEqual(['2', '2']);
      expect(lines('.task')).toEqual([
        'Stake tomatoes Tomato · Sun Gold · Due 2 December',
        'Water the seedlings Whole space · Today',
      ]);
      expect(card().querySelector('.task__overdue')?.textContent?.trim()).toBe('Due 2 December');
      expect(lines('.planting__name')).toEqual(['Tomato · Sun Gold', 'Basil']);
      expect(lines('.planting__start')).toEqual(['Sown 12 November', 'Sown 12 November']);
      // The phone row is named by its visible text, so the start date is read too.
      expect(row('Basil').textContent!.replace(/\s+/g, ' ').trim()).toBe(
        'Log work Basil Sown 12 November',
      );
      expect(row('Basil').hasAttribute('aria-label')).toBe(false);
      expect(labelled('More for Basil')).not.toBeNull();

      await visit(herbs);
      await until(() => lines('.task').length === 1, 'the herb spiral tasks');
      expect(lines('.task')).toEqual(['Pinch out Basil · Today']);
    });

    it('offers Add a planting first in an empty space', async () => {
      await visit(patio);
      await until(() => text('.no-plantings') === 'No plantings in this space yet.', 'empty');

      expect(lines('.actions button')).toEqual(['Add a planting', 'Log work here']);
      expect(card().querySelector('.actions button')?.getAttribute('matbutton')).toBe('filled');
      expect(card().querySelector('.section__head')).toBeNull();
    });

    it('shows a Log work button on each planting row on a desktop', async () => {
      wide.set(true);
      await plant(patio, 'Basil');
      await visit(patio);
      await until(() => lines('.planting').length === 1, 'planting shown');

      expect(labelled('Log work for Basil').textContent?.trim()).toBe('Log work');
      expect(card().querySelector('.planting__main')).toBeNull();
    });

    it('marks a task done with Undo, and unticking counts as Undo', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await task('Weed the edges', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 2, 'tasks shown');

      checkbox('Water the seedlings').click();
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      expect(checkbox('Water the seedlings').checked).toBe(true);
      expect(card().querySelector('.task--done')?.textContent).toContain('Water the seedlings');
      expect(await openTitles()).toEqual(['Weed the edges']);

      body().querySelector<HTMLButtonElement>('mat-snack-bar-container button')!.click();
      await until(
        () => document.activeElement === checkbox('Water the seedlings'),
        'focus back on the checkbox once the task is open again',
      );
      expect(checkbox('Water the seedlings').checked).toBe(false);
      expect(await openTitles()).toEqual(['Water the seedlings', 'Weed the edges']);

      checkbox('Weed the edges').click();
      // The message can show just before the checkbox stops waiting for the write.
      await until(
        () =>
          snackBar() === 'Done: Weed the edges Undo' &&
          checkbox('Weed the edges').getAttribute('aria-disabled') !== 'true',
        'second done message, with the checkbox ready',
      );
      checkbox('Weed the edges').click();
      await until(() => snackBar() === '', 'message closed by unticking');
      expect(await openTitles()).toEqual(['Water the seedlings', 'Weed the edges']);
    });

    it('keeps an earlier completion when another task is ticked', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await task('Weed the edges', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 2, 'tasks shown');

      checkbox('Water the seedlings').click();
      await until(() => snackBar().startsWith('Done: Water'), 'first message');
      checkbox('Weed the edges').click();
      await until(() => snackBar().startsWith('Done: Weed'), 'second message');

      await until(() => lines('.task').length === 1, 'first task left the list');
      expect(await TestBed.inject(TaskPersistence).listOpen(garden.id)).toEqual([]);
    });

    it('opens Log work for a planting row and for the whole space', async () => {
      const basil = await plant(patio, 'Basil');
      const logWork = vi.spyOn(TestBed.inject(LogWorkHandler), 'logWork').mockResolvedValue(false);
      await visit(patio);
      await until(() => lines('.planting').length === 1, 'planting shown');

      row('Basil').click();
      button('Log work here')!.click();

      expect(logWork.mock.calls).toEqual([
        [patio, { kind: 'planting', plantingId: basil.id }],
        [patio, { kind: 'space', spaceId: patio.id }],
      ]);
    });

    it('opens the growing guide first in the menu and returns focus to the menu button', async () => {
      await plant(patio, 'Basil');
      await visit(patio);
      await until(() => lines('.planting').length === 1, 'planting shown');

      labelled('More for Basil').click();
      await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
      const item = body().querySelector<HTMLElement>('.mat-mdc-menu-item')!;
      expect(item.textContent).toContain('Growing guide');
      item.click();

      await until(
        () => text('hortinis-growing-guide .message h3') === '“Basil” is your own crop name',
        'guide open',
      );
      expect(document.activeElement?.id).toBe('guide-name');
      body().querySelector<HTMLElement>('hortinis-growing-guide [aria-label="Back"]')!.click();
      await until(
        () => document.activeElement === labelled('More for Basil'),
        'focus on the menu button',
      );
      expect(url()).toBe(`/walk/${garden.id}/${patio.id}`);
    });

    it('moves a planting to another space and stays on the visited one', async () => {
      const basil = await plant(patio, 'Basil');
      await plant(patio, 'Lettuce');
      vi.spyOn(TestBed.inject(PlantingDialogs), 'change').mockImplementation(async (planting) => {
        const result = await TestBed.inject(PlantingService).change(planting.id, {
          ...planting,
          spaceId: herbs.id,
        });
        return result.ok ? result.value : undefined;
      });
      await visit(patio);
      await until(() => lines('.planting').length === 2, 'plantings shown');

      labelled('More for Basil').click();
      await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
      Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
        .find((item) => item.textContent?.includes('Change'))!
        .click();

      await until(() => lines('.planting').length === 1, 'Basil left the space');
      expect(url()).toBe(`/walk/${garden.id}/${patio.id}`);
      expect(lines('.planting__name')).toEqual(['Lettuce']);
      expect((await TestBed.inject(PlantingPersistence).listBySpace(herbs.id))[0]?.id).toBe(
        basil.id,
      );
      await until(
        () => document.activeElement === heading('plantings-heading'),
        'focus on Plantings after the move',
      );
    });

    it('moves focus to Add a planting when the last planting moves away', async () => {
      await plant(patio, 'Basil');
      vi.spyOn(TestBed.inject(PlantingDialogs), 'change').mockImplementation(async (planting) => {
        const result = await TestBed.inject(PlantingService).change(planting.id, {
          ...planting,
          spaceId: herbs.id,
        });
        return result.ok ? result.value : undefined;
      });
      await visit(patio);
      await until(() => lines('.planting').length === 1, 'planting shown');

      labelled('More for Basil').click();
      await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
      Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
        .find((item) => item.textContent?.includes('Change'))!
        .click();

      await until(
        () => document.activeElement === button('Add a planting'),
        'focus on Add a planting',
      );
    });

    it('removes a planting at once and moves focus to the plantings heading', async () => {
      await plant(patio, 'Basil');
      await plant(patio, 'Lettuce');
      await visit(patio);
      await until(() => lines('.planting').length === 2, 'plantings shown');

      labelled('More for Lettuce').click();
      await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
      Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
        .find((item) => item.textContent?.includes('Remove'))!
        .click();

      await until(() => lines('.planting').length === 1, 'Lettuce removed');
      await until(() => snackBar() === 'Planting removed: Lettuce', 'message');
      await until(
        () => document.activeElement === card().querySelector('#plantings-heading'),
        'focus on Plantings',
      );
    });

    it('moves focus when the planting was already removed in another tab', async () => {
      await plant(patio, 'Basil');
      await plant(patio, 'Lettuce');
      const service = TestBed.inject(PlantingService);
      vi.spyOn(service, 'remove').mockImplementation(async (id) => {
        await TestBed.inject(PlantingPersistence).remove(id);
        return { ok: false, failure: 'planting-unavailable' };
      });
      await visit(patio);
      await until(() => lines('.planting').length === 2, 'plantings shown');

      labelled('More for Lettuce').click();
      await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
      Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
        .find((item) => item.textContent?.includes('Remove'))!
        .click();

      await until(() => snackBar() === 'Planting removed: Lettuce', 'message');
      await until(
        () => document.activeElement === heading('plantings-heading'),
        'focus on Plantings',
      );
    });

    it('undoes a completion from its message after moving to another space', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 1, 'task shown');

      checkbox('Water the seedlings').click();
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      button('Next space Herb spiral')?.click();
      await visit(herbs);
      undoButton().click();

      await until(() => snackBar() === '', 'message closed');
      await harness.fixture.whenStable();
      expect(await openTitles()).toEqual(['Water the seedlings']);
    });

    it('waits for a completion before the checkbox can change again', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 1, 'task shown');
      const held = holdComplete();
      const reopen = vi.spyOn(TestBed.inject(TaskService), 'reopen');

      checkbox('Water the seedlings').click();
      await until(() => waiting('Water the seedlings'), 'checkbox waits');
      checkbox('Water the seedlings').click();
      held.release();

      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      expect(reopen).not.toHaveBeenCalled();
      expect(checkbox('Water the seedlings').checked).toBe(true);
      expect(await openTitles()).toEqual([]);

      undoButton().click();
      await until(() => !checkbox('Water the seedlings')?.checked, 'undone');
      await until(() => reopen.mock.calls.length === 1, 'reopened');
      await harness.fixture.whenStable();
      expect(await openTitles()).toEqual(['Water the seedlings']);
    });

    it('keeps the second task ticked with a working Undo when the first completion fails', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await task('Weed the edges', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 2, 'tasks shown');
      const held = holdComplete();

      checkbox('Water the seedlings').click();
      await until(() => waiting('Water the seedlings'), 'first write pending');
      checkbox('Weed the edges').click();
      await until(() => snackBar() === 'Done: Weed the edges Undo', 'second done message');
      held.release('fail');

      await until(() => !waiting('Water the seedlings'), 'first write failed');
      expect(snackBar()).toBe('Done: Weed the edges Undo');
      expect(checkbox('Weed the edges').checked).toBe(true);
      expect(await openTitles()).toEqual(['Water the seedlings']);

      undoButton().click();
      await until(
        () => document.activeElement === checkbox('Weed the edges'),
        'the second task reopened',
      );
      expect(await openTitles()).toEqual(['Water the seedlings', 'Weed the edges']);
    });

    it('says so when a completion fails and no Done message is shown', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 1, 'task shown');
      const held = holdComplete();

      checkbox('Water the seedlings').click();
      held.release('fail');

      await until(() => snackBar() === 'Could not update the task.', 'failure message');
      expect(checkbox('Water the seedlings').checked).toBe(false);
      expect(await openTitles()).toEqual(['Water the seedlings']);
    });

    it('keeps a task ticked again after Undo when the first message closes late', async () => {
      // The first Done message closes only when the test says so.
      const snackBars = TestBed.inject(MatSnackBar);
      const openMessage = snackBars.open.bind(snackBars);
      let closeFirst!: () => void;
      const firstClosed = new Promise<MatSnackBarDismiss>(
        (resolve) => (closeFirst = () => resolve({ dismissedByAction: true })),
      );
      vi.spyOn(snackBars, 'open').mockImplementationOnce((...args) => {
        const ref = openMessage(...args);
        ref.afterDismissed = () => from(firstClosed);
        return ref;
      });
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 1, 'task shown');

      checkbox('Water the seedlings').click();
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      undoButton().click();
      await until(
        () => document.activeElement === checkbox('Water the seedlings'),
        'reopened and focused',
      );

      // The second completion waits while the first message finishes closing.
      const held = holdComplete();
      checkbox('Water the seedlings').click();
      closeFirst();
      await harness.fixture.whenStable();
      held.release();

      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'second done message');
      expect(lines('.task--done')).toHaveLength(1);
      expect(checkbox('Water the seedlings').checked).toBe(true);
      expect(await openTitles()).toEqual([]);
    });

    it('lets a task completed elsewhere after Undo leave Due here', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 1, 'task shown');

      checkbox('Water the seedlings').click();
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      undoButton().click();
      await until(
        () => document.activeElement === checkbox('Water the seedlings'),
        'reopened and focused',
      );

      const [open] = await TestBed.inject(TaskPersistence).listOpen(garden.id);
      await TestBed.inject(TaskService).complete(garden.id, open!.id);
      await until(() => lines('.task').length === 0, 'the task left Due here');
    });

    it('keeps focus on the card when a focused done row leaves', async () => {
      await task('Water the seedlings', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await task('Weed the edges', '2026-12-04', { kind: 'space', spaceId: patio.id });
      await visit(patio);
      await until(() => lines('.task').length === 2, 'tasks shown');

      checkbox('Water the seedlings').focus();
      checkbox('Water the seedlings').click();
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      expect(document.activeElement).toBe(checkbox('Water the seedlings'));
      TestBed.inject(MatSnackBar).dismiss();

      await until(() => lines('.task').length === 1, 'done row left');
      await until(() => document.activeElement === heading('due-heading'), 'focus on Due here');
    });

    describe('suggestions', () => {
      async function dry(planting: Planting): Promise<string> {
        const result = await TestBed.inject(SuggestionService).recordCheck(
          garden.id,
          generateUuidV7(),
          { plantingId: planting.id, observation: 'dry', date: TestBed.inject(CLOCK).today() },
        );
        if (!result.ok || !result.value) throw new Error('No suggestion.');
        return result.value;
      }

      it('marks a planting with an open suggestion, named in the row on a phone', async () => {
        const basil = await plant(patio, 'Basil');
        await plant(patio, 'Tomato');
        await dry(basil);

        await visit(patio);
        await until(() => lines('.mark').length === 1, 'mark');
        expect(row('Basil').textContent!.replace(/\s+/g, ' ').trim()).toBe(
          'Log work Basil Sown 12 November Suggestion: Water Basil Water Basil',
        );
        expect(row('Basil').querySelector('.mark > span[aria-hidden="true"]')?.textContent).toBe(
          'Water Basil',
        );
        expect(row('Tomato').querySelector('.mark')).toBeNull();
      });

      it('opens the suggestion from its mark on a larger screen', async () => {
        wide.set(true);
        const basil = await plant(patio, 'Basil');
        await dry(basil);

        await visit(patio);
        await until(() => !!labelled('Suggestion: Water Basil'), 'mark button');
        labelled('Suggestion: Water Basil').click();
        await until(
          () => text('hortinis-suggestion-dialog h2') === 'Water Basil',
          'suggestion dialog',
        );
      });

      it('moves focus to the planting row after answering from its mark', async () => {
        wide.set(true);
        const basil = await plant(patio, 'Basil');
        await dry(basil);

        await visit(patio);
        await until(() => !!labelled('Suggestion: Water Basil'), 'mark button');
        labelled('Suggestion: Water Basil').focus();
        labelled('Suggestion: Water Basil').click();
        await until(() => !!body().querySelector('hortinis-suggestion-dialog button'), 'dialog');
        Array.from(body().querySelectorAll<HTMLButtonElement>('hortinis-suggestion-dialog button'))
          .find((element) => element.textContent?.trim() === 'Add to tasks')!
          .click();

        await until(() => !body().querySelector('hortinis-suggestion-dialog'), 'closed');
        await until(() => document.activeElement === labelled('Log work for Basil'), 'row focus');
        expect(document.activeElement).not.toBe(document.body);
      });

      it('shows a task made from a suggestion with its bulb, and Mark done records Watering', async () => {
        const basil = await plant(patio, 'Basil');
        const id = await dry(basil);
        await TestBed.inject(SuggestionService).accept(
          garden.id,
          id,
          generateUuidV7(),
          'Water Basil',
        );

        await visit(patio);
        await until(() => lines('.task').length === 1, 'task');
        expect(lines('.mark')).toEqual([]);
        expect(card().querySelector('.task__from')?.getAttribute('aria-label')).toBe(
          'From a suggestion',
        );
        checkbox('Water Basil. Records Watering.').click();
        await until(() => snackBar() === 'Watering recorded: Basil Undo', 'message');
      });
    });
    describe('crop projects', () => {
      async function project(
        name: string,
        window?: [string, string],
        wait = false,
      ): Promise<HortinisUuid> {
        const id = generateUuidV7();
        const result = await TestBed.inject(CropProjectService).create(garden.id, id, {
          spaceId: patio.id,
          crop: { source: 'own', name },
          start: 'sown',
          ...(window
            ? { window: { start: window[0] as LocalDate, end: window[1] as LocalDate } }
            : {}),
          wait,
        });
        if (!result.ok) throw new Error(result.failure);
        return id;
      }

      async function menuItem(planting: string, name: string): Promise<void> {
        labelled(`More for ${planting}`).click();
        await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
        Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
          .find((item) => item.textContent?.trim().startsWith(name))!
          .click();
      }

      it('lists under Planned here the projects whose window has started, waiting ones on one line', async () => {
        await plant(patio, 'Basil');
        await project('Garlic', ['2026-12-04', '2026-12-20']);
        await project('Onion', ['2026-12-05', '2026-12-20']);
        await project('Leek', ['2026-11-01', '2026-11-30']);
        await project('Broad bean', ['2026-12-01', '2026-12-31'], true);
        await project('Shallot');

        await visit(patio);
        await until(() => lines('.project').length === 3, 'planned projects');
        expect(lines('#planned-heading')).toEqual(['Planned here']);
        expect(lines('.project__open')).toEqual([
          'Leek Sow · 1–30 November Window ended Mon 30 Nov',
          'Broad bean Waiting for: Basil',
          'Garlic Sow · 4–20 December Open until Sun 20 Dec',
        ]);
        expect(card().querySelector('.project--waiting .project__line')).toBeNull();
        expect(labelled('Record sowing: Garlic')).not.toBeNull();
      });

      it('offers the guide, Clear and Remove in the planting menu, each with its second line', async () => {
        await plant(patio, 'Basil');
        await visit(patio);
        await until(() => lines('.planting').length === 1, 'planting shown');

        labelled('More for Basil').click();
        await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu open');
        expect(
          Array.from(body().querySelectorAll('.mat-mdc-menu-item'), (item) =>
            item.textContent!.replace(/\s+/g, ' ').trim(),
          ),
        ).toEqual([
          'Growing guide Read what the catalog says',
          'Clear… Finished · its history stays',
          'Change',
          'Remove Added by mistake · deletes its history',
        ]);
      });

      it('clears a planting from the menu; it leaves the walk and the project waiting for it is ready', async () => {
        await plant(patio, 'Basil');
        const id = await project('Broad bean', ['2026-12-01', '2026-12-31'], true);
        await visit(patio);
        await until(() => lines('.planting').length === 1, 'planting shown');

        await menuItem('Basil', 'Clear');
        await until(
          () => !!body().querySelector('hortinis-clear-planting h2')?.textContent,
          'sheet',
        );
        Array.from(body().querySelectorAll<HTMLButtonElement>('hortinis-clear-planting button'))
          .find((element) => element.textContent?.trim() === 'Clear')!
          .click();

        await until(() => lines('.planting').length === 0, 'Basil gone from the walk');
        await until(
          () => snackBar() === 'Basil cleared. Broad bean is ready. Undo',
          'ready message',
        );
        await until(
          () => lines('.project__open')[0] === 'Broad bean Sow · 1–31 December Ready',
          'project ready',
        );
        await until(
          () => document.activeElement?.getAttribute('data-record') === id,
          'focus on Record',
        );
      });

      it('puts focus back on the planting after Undo of Clear', async () => {
        await plant(patio, 'Basil');
        await plant(patio, 'Lettuce');
        await visit(patio);
        await until(() => lines('.planting').length === 2, 'plantings shown');

        await menuItem('Lettuce', 'Clear');
        await until(
          () => !!body().querySelector('hortinis-clear-planting h2')?.textContent,
          'sheet',
        );
        Array.from(body().querySelectorAll<HTMLButtonElement>('hortinis-clear-planting button'))
          .find((element) => element.textContent?.trim() === 'Clear')!
          .click();
        await until(() => lines('.planting').length === 1, 'Lettuce gone');
        await until(() => snackBar() === 'Lettuce cleared. Undo', 'message');

        undoButton().click();
        await until(() => lines('.planting').length === 2, 'Lettuce back');
        await until(() => document.activeElement === row('Lettuce'), 'focus on Lettuce');
      });

      it('moves focus to the next planned project after deleting one from its screen', async () => {
        const garlic = await project('Garlic', ['2026-12-01', '2026-12-20']);
        const leek = await project('Leek', ['2026-12-02', '2026-12-20']);
        await visit(patio);
        await until(() => lines('.project').length === 2, 'planned projects');

        card().querySelector<HTMLElement>(`[data-project="${garlic}"]`)!.click();
        await until(
          () => body().querySelector('hortinis-project-screen .head__name') !== null,
          'screen',
        );
        labelled('More for this crop project').click();
        await until(() => body().querySelector('.mat-mdc-menu-item') !== null, 'menu');
        Array.from(body().querySelectorAll<HTMLElement>('.mat-mdc-menu-item'))
          .find((item) => item.textContent?.trim() === 'Delete')!
          .click();

        await until(() => lines('.project').length === 1, 'Garlic gone');
        await until(
          () => document.activeElement === card().querySelector(`[data-project="${leek}"]`),
          'focus on Leek',
        );
      });

      it('records a planned project from the card, and focus moves to the new planting', async () => {
        await project('Garlic', ['2026-12-01', '2026-12-20']);
        await visit(patio);
        await until(() => lines('.project').length === 1, 'planned project');

        labelled('Record sowing: Garlic').click();
        await until(
          () => !!body().querySelector('hortinis-record-project h2')?.textContent,
          'sheet',
        );
        Array.from(body().querySelectorAll<HTMLButtonElement>('hortinis-record-project button'))
          .find((element) => element.textContent?.trim() === 'Record sowing')!
          .click();

        await until(() => lines('.project').length === 0, 'project done');
        await until(() => lines('.planting').length === 1, 'planting added');
        await until(() => snackBar() === 'Garlic sown in Patio container. Undo', 'message');
        await until(() => document.activeElement === row('Garlic'), 'focus on the new planting');
      });
    });
  });
});
