import 'fake-indexeddb/auto';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { SpaceService } from '../space/space-service';
import { Garden } from './garden';
import { GardenService } from './garden-service';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { TaskService } from '../task/task-service';

describe('Garden', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<Garden>;
  let gardens: GardenService;

  const names = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('li > span'),
      (item) => item.textContent,
    );

  const host = () => fixture.nativeElement as HTMLElement;
  const deleteButton = (index: number) =>
    host().querySelectorAll<HTMLButtonElement>('li button')[index]!;
  const confirmation = () => document.querySelector<HTMLElement>('hortinis-delete-garden');

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function rendered(expected: string[]): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt++) {
      await fixture.whenStable();
      if (JSON.stringify(names()) === JSON.stringify(expected)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(names()).toEqual(expected);
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-garden-page-${crypto.randomUUID()}`);
    await TestBed.configureTestingModule({
      imports: [Garden, MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    }).compileComponents();
    gardens = TestBed.inject(GardenService);
    fixture = TestBed.createComponent(Garden);
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    fixture.destroy();
    database.close();
    await database.delete();
  });

  it('shows gardens created elsewhere without reloading', async () => {
    await rendered([]);
    await gardens.createGarden({ name: 'Kitchen garden' });
    await rendered(['Kitchen garden']);
  });

  it('removes a deleted garden from the list', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    await gardens.createGarden({ name: 'Orchard' });
    await rendered(['Kitchen garden', 'Orchard']);

    await expect(gardens.deleteGarden(kitchen.id)).resolves.toEqual({ ok: true });
    await rendered(['Orchard']);
  });

  it('offers "Create a garden" under a focusable page heading', async () => {
    await rendered([]);
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toBe('Gardens');
    expect(element.querySelector('h1')?.tabIndex).toBe(-1);
    expect(element.querySelector('button[matButton]')?.textContent?.trim()).toBe('Create a garden');
  });

  it('reports a missing garden as an expected failure', async () => {
    await expect(gardens.deleteGarden(generateUuidV7())).resolves.toEqual({
      ok: false,
      failure: 'not-found',
    });
  });

  it('names the garden in each delete button, in English and French', async () => {
    await gardens.createGarden({ name: 'Kitchen garden' });
    await gardens.createGarden({ name: 'Orchard' });
    await rendered(['Kitchen garden', 'Orchard']);
    const labels = () =>
      Array.from(host().querySelectorAll('li button'), (button) =>
        button.getAttribute('aria-label'),
      );

    expect(labels()).toEqual(['Delete Kitchen garden', 'Delete Orchard']);
    TestBed.inject(AppLanguage).select('fr');
    await fixture.whenStable();
    expect(labels()).toEqual(['Supprimer Kitchen garden', 'Supprimer Orchard']);
  });

  it('deletes a garden without spaces at once', async () => {
    await gardens.createGarden({ name: 'Kitchen garden' });
    await rendered(['Kitchen garden']);

    deleteButton(0).click();
    await rendered([]);
    expect(confirmation()).toBeNull();
    expect(document.activeElement).toBe(host().querySelector('h1'));
  });

  it('asks before deleting a garden with a space', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    await TestBed.inject(SpaceService).createSpace(kitchen.id, { name: 'North bed' });
    await rendered(['Kitchen garden']);
    const dialogButtons = () =>
      Array.from(confirmation()!.querySelectorAll<HTMLButtonElement>('button'));

    deleteButton(0).click();
    await stable();
    expect(confirmation()?.querySelector('h2')?.textContent?.trim()).toBe('Delete Kitchen garden?');
    expect(confirmation()?.querySelector('p')?.textContent?.trim()).toBe(
      'Everything in it will no longer appear either.',
    );
    expect(dialogButtons().map((button) => button.textContent?.trim())).toEqual([
      'Cancel',
      'Delete',
    ]);

    dialogButtons()[0]!.click();
    await stable();
    expect(confirmation()).toBeNull();
    await rendered(['Kitchen garden']);

    deleteButton(0).click();
    await stable();
    dialogButtons()[1]!.click();
    await rendered([]);
    expect(confirmation()).toBeNull();
  });

  it.each([
    ['an open task', false],
    ['only a completed task', true],
  ])('asks before deleting a garden without spaces but with %s', async (_, completed) => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const tasks = TestBed.inject(TaskService);
    const id = generateUuidV7();
    await tasks.add(kitchen.id, id, { title: 'Buy seed potatoes' });
    if (completed) {
      await tasks.complete(kitchen.id, id);
    }
    await rendered(['Kitchen garden']);

    deleteButton(0).click();
    await stable();
    expect(confirmation()?.querySelector('h2')?.textContent?.trim()).toBe('Delete Kitchen garden?');
    expect(confirmation()?.querySelector('p')?.textContent?.trim()).toBe(
      'Everything in it will no longer appear either.',
    );

    Array.from(confirmation()!.querySelectorAll<HTMLButtonElement>('button'))[1]!.click();
    await rendered([]);
  });

  it('opens one confirmation on a double click', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    await TestBed.inject(SpaceService).createSpace(kitchen.id, { name: 'North bed' });
    await rendered(['Kitchen garden']);

    deleteButton(0).click();
    deleteButton(0).click();
    await stable();

    expect(document.querySelectorAll('hortinis-delete-garden')).toHaveLength(1);
  });

  it('clears an earlier failure when the gardener cancels the next deletion', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    await TestBed.inject(SpaceService).createSpace(kitchen.id, { name: 'North bed' });
    await rendered(['Kitchen garden']);
    const disable = vi
      .spyOn(TestBed.inject(GardenPersistence), 'disableGarden')
      .mockRejectedValueOnce(new Error('Storage failed.'));

    deleteButton(0).click();
    await stable();
    confirmation()!.querySelectorAll<HTMLButtonElement>('button')[1]!.click();
    await stable();
    expect(host().querySelector('[role="alert"]')).not.toBeNull();
    expect(disable).toHaveBeenCalledOnce();

    deleteButton(0).click();
    await stable();
    confirmation()!.querySelectorAll<HTMLButtonElement>('button')[0]!.click();
    await stable();
    expect(host().querySelector('[role="alert"]')).toBeNull();
  });

  it('shows an alert when deleting fails', async () => {
    await gardens.createGarden({ name: 'Kitchen garden' });
    await rendered(['Kitchen garden']);
    vi.spyOn(TestBed.inject(GardenPersistence), 'disableGarden').mockRejectedValue(
      new Error('Storage failed.'),
    );

    deleteButton(0).click();
    await stable();

    expect(host().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Could not delete the garden.',
    );
    await rendered(['Kitchen garden']);
  });
});
