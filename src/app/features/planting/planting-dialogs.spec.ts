import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { ActivityService } from '../activity/activity-service';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type Garden } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type Planting } from '../planting';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { TaskService } from '../task/task-service';
import { PlantingDialogs } from './planting-dialogs';
import { PlantingService } from './planting-service';

describe('PlantingDialogs', () => {
  let database: HortinisDatabase;
  let garden: Garden;
  let patio: Space;
  let herbs: Space;

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const pane = () => document.querySelector<HTMLElement>('mat-dialog-container')!;
  const title = () => text(pane()?.querySelector('h2'));
  const snackBar = () =>
    text(document.querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));
  const submit = () => pane().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const button = (name: string) =>
    Array.from(pane().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    )!;
  const field = (label: string) =>
    Array.from(pane().querySelectorAll('mat-form-field')).find(
      (element) => text(element.querySelector('mat-label')) === label,
    )!;
  const control = (label: string) => field(label).querySelector<HTMLInputElement>('input')!;
  const hint = (label: string) => text(field(label).querySelector('mat-hint'));
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('mat-option'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Waits until `check` passes; the dialogs load on demand, so their parts appear late. */
  async function settled(check: () => boolean): Promise<void> {
    const passes = () => {
      try {
        return check();
      } catch {
        return false;
      }
    };
    for (let attempt = 0; attempt < 100 && !passes(); attempt++) {
      await stable();
    }
    expect(passes()).toBe(true);
  }

  async function type(label: string, value: string): Promise<void> {
    const input = control(label);
    input.dispatchEvent(new FocusEvent('focusin'));
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await stable();
  }

  async function choose(option: string): Promise<void> {
    await click(options().find((element) => text(element).startsWith(option))!);
  }

  async function space(name: string): Promise<Space> {
    const result = await TestBed.inject(SpaceService).createSpace(garden.id, { name });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  async function plant(name: string, where = patio): Promise<Planting> {
    const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
      spaceId: where.id,
      crop: { source: 'own', name },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  async function install(): Promise<void> {
    await TestBed.inject(CatalogPreviewService).import(
      [...previewFixture({ bilingual: true })].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  const plantings = (where = patio) => TestBed.inject(PlantingPersistence).listBySpace(where.id);

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-planting-dialogs-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 10)) },
        { provide: Device, useValue: { wide: () => false } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    TestBed.inject(AppLanguage).select('en');
    garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
    patio = await space('Patio container');
    herbs = await space('Herb spiral');
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    await stable();
    database.close();
    await database.delete();
  });

  describe('Add a planting', () => {
    it('chooses a catalog crop and variety found by name', async () => {
      await install();
      const added = TestBed.inject(PlantingDialogs).add(patio);
      await settled(() => hint('Crop') === 'Search the catalog or type your own name.');
      expect(title()).toBe('Add a planting');

      await type('Crop', 'fix');
      expect(options().map(text)).toEqual([
        'Fixture plant 1 variety',
        'Use “fix” as your own crop',
      ]);
      expect(text(options()[0]!.querySelector('b'))).toBe('Fix');
      await choose('Fixture plant');
      expect(control('Crop').value).toBe('Fixture plant');
      expect(hint('Variety (optional)')).toBe('Choose a catalog variety or type your own.');

      await type('Variety (optional)', 'cult');
      expect(options().map(text)).toEqual(['Fixture cultivar', 'Use “cult” as your own variety']);
      await choose('Fixture cultivar');
      await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[0]!);
      expect(text(field('Sowing date').querySelector('mat-label'))).toBe('Sowing date');
      await click(submit());

      const planting = await added;
      expect(planting).toMatchObject({
        spaceId: patio.id,
        crop: { source: 'catalog', subjectId: 'plant', release: '1.0.0' },
        variety: { source: 'catalog', subjectId: 'cultivar', release: '1.0.0' },
        start: 'sown',
        date: '2026-06-16',
      });
      expect(await plantings()).toEqual([planting]);
    });

    it('marks a name missing in French with its English tag and keeps an own crop', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await install();
      const added = TestBed.inject(PlantingDialogs).add(patio);
      await settled(() => hint('Culture').startsWith('Cherchez'));

      await type('Culture', 'type');
      const [growingType, own] = options();
      expect(text(growingType)).toBe('English growing type EN nom anglais');
      expect(growingType!.querySelector('.tag')?.getAttribute('lang')).toBe('en');
      expect(text(own)).toBe('Utiliser « type » comme culture personnelle');

      await type('Culture', 'Mâche');
      await choose('Utiliser « Mâche »');
      expect(text(field('Culture'))).toContain('nom personnel');
      await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[1]!);
      await click(submit());

      expect(await added).toMatchObject({ crop: { source: 'own', name: 'Mâche' } });
    });

    it('types an own crop when no catalog is installed', async () => {
      const added = TestBed.inject(PlantingDialogs).add(patio);
      await settled(() => hint('Crop') === 'No plant catalog is installed. Type the crop name.');

      await type('Crop', 'Pepper');
      expect(options()).toEqual([]);
      await click(submit());
      expect(text(pane().querySelector('.error'))).toBe('Choose Sown or Planted.');
      await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[1]!);
      await click(submit());

      expect(await added).toMatchObject({
        crop: { source: 'own', name: 'Pepper' },
        start: 'planted',
      });
    });

    it('opens the growing guide above the form and keeps every entry', async () => {
      await install();
      void TestBed.inject(PlantingDialogs).add(patio);
      await settled(() => title() === 'Add a planting');
      await settled(() => !!field('Crop').querySelector('mat-icon'));
      await type('Crop', 'fix');
      await choose('Fixture plant');
      await type('Variety (optional)', 'Gold');
      await click(button('Sown'));

      const row = pane().querySelector<HTMLElement>('hortinis-guide-link button')!;
      row.focus();
      await click(row);
      const guide = () => document.querySelector<HTMLElement>('hortinis-growing-guide');
      await settled(() => text(guide()?.querySelector('#guide-name')) === 'Fixture plant');
      await click(guide()!.querySelector<HTMLElement>('[aria-label="Back"]')!);
      await settled(() => !guide());

      expect(title()).toBe('Add a planting');
      expect(document.activeElement).toBe(row);
      expect(control('Crop').value).toBe('Fixture plant');
      expect(control('Variety (optional)').value).toBe('Gold');
      expect(button('Sown').getAttribute('aria-checked')).toBe('true');
    });

    it('closes without adding on Cancel', async () => {
      const added = TestBed.inject(PlantingDialogs).add(patio);
      await settled(() => !!pane());
      await type('Crop', 'Pepper');
      await click(button('Cancel'));

      expect(await added).toBeUndefined();
      expect(await plantings()).toEqual([]);
    });
  });

  describe('Change planting', () => {
    it('moves a planting to another space and says where it went', async () => {
      const basil = await plant('Basil');
      const changed = TestBed.inject(PlantingDialogs).change(basil, 'Patio container');
      await settled(() => title() === 'Change planting');
      expect(control('Crop').value).toBe('Basil');
      expect(control('Sowing date').value).toBe('12 May 2026');
      await settled(() => text(field('Space')).includes('Patio container'));
      expect(hint('Space')).toBe('Its history and tasks go with it.');

      await click(field('Space').querySelector<HTMLElement>('.mat-mdc-select-trigger')!);
      await choose('Herb spiral');
      await click(submit());

      expect(await changed).toMatchObject({ id: basil.id, spaceId: herbs.id });
      await settled(() => snackBar() === 'Basil moved to Herb spiral');
      expect(await plantings()).toEqual([]);
      expect(await plantings(herbs)).toMatchObject([{ id: basil.id }]);
    });

    it('changes the crop and the start without a message when the space stays', async () => {
      const lettuce = await plant('Lettuce');
      const changed = TestBed.inject(PlantingDialogs).change(lettuce, 'Patio container');
      await settled(() => title() === 'Change planting');
      await type('Crop', 'Lamb’s lettuce');
      await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[1]!);
      await click(submit());

      expect(await changed).toMatchObject({
        crop: { source: 'own', name: 'Lamb’s lettuce' },
        start: 'planted',
        spaceId: patio.id,
      });
      expect(snackBar()).toBe('');
    });

    it('offers the planting’s own space when the spaces cannot be read', async () => {
      const basil = await plant('Basil');
      vi.spyOn(TestBed.inject(SpacePersistence), 'listSpaces').mockRejectedValue(
        new Error('Read failed.'),
      );
      const changed = TestBed.inject(PlantingDialogs).change(basil, 'Patio container');
      await settled(() => title() === 'Change planting');

      expect(text(field('Space').querySelector('.mat-mdc-select-value'))).toBe('Patio container');
      await click(field('Space').querySelector<HTMLElement>('.mat-mdc-select-trigger')!);
      expect(options().map(text)).toEqual(['Patio container']);
      await choose('Patio container');
      await type('Crop', 'Thai basil');
      await click(submit());

      expect(await changed).toMatchObject({
        crop: { source: 'own', name: 'Thai basil' },
        spaceId: patio.id,
      });
      expect(snackBar()).toBe('');
    });
  });

  describe('Remove planting', () => {
    it('removes a planting with only its own entry at once', async () => {
      const lettuce = await plant('Lettuce');

      expect(await TestBed.inject(PlantingDialogs).remove(lettuce)).toBe(true);
      expect(document.querySelector('hortinis-remove-planting')).toBeNull();
      await settled(() => snackBar() === 'Planting removed: Lettuce');
      expect(await plantings()).toEqual([]);
    });

    it('asks first when history entries or tasks go with it', async () => {
      const basil = await plant('Basil');
      await TestBed.inject(ActivityService).logWork(garden.id, generateUuidV7(), {
        work: { kind: 'weeding' },
        target: { kind: 'planting', plantingId: basil.id },
        date: '2026-06-15' as LocalDate,
      });
      await TestBed.inject(TaskService).add(garden.id, generateUuidV7(), {
        title: 'Pinch out',
        target: { kind: 'planting', plantingId: basil.id },
      });
      const dialogs = TestBed.inject(PlantingDialogs);

      const kept = dialogs.remove(basil);
      await settled(() => title() === 'Remove Basil?');
      expect(text(pane().querySelector('p'))).toBe(
        'Its 1 history entry and 1 task will be removed too.',
      );
      await click(button('Cancel'));
      expect(await kept).toBe(false);
      expect(await plantings()).toHaveLength(1);

      const removed = dialogs.remove(basil);
      await settled(() => title() === 'Remove Basil?');
      await click(button('Remove'));
      expect(await removed).toBe(true);
      await settled(() => snackBar() === 'Planting removed: Basil');
      expect(await plantings()).toEqual([]);
    });

    it('says so when what goes with the planting cannot be read', async () => {
      const basil = await plant('Basil');
      vi.spyOn(TestBed.inject(PlantingService), 'usage').mockRejectedValue(
        new Error('Read failed.'),
      );

      expect(await TestBed.inject(PlantingDialogs).remove(basil)).toBe(false);
      await settled(() => snackBar() === 'Could not remove the planting.');
      expect(await plantings()).toHaveLength(1);
    });

    it('counts a planting another tab already removed as removed', async () => {
      const lettuce = await plant('Lettuce');
      const service = TestBed.inject(PlantingService);
      const usage = service.usage.bind(service);
      vi.spyOn(service, 'usage').mockImplementation(async (id) => {
        const result = await usage(id);
        await TestBed.inject(PlantingPersistence).remove(id);
        return result;
      });

      expect(await TestBed.inject(PlantingDialogs).remove(lettuce)).toBe(true);
      await settled(() => snackBar() === 'Planting removed: Lettuce');
    });

    it('words the counts for one item and for several, in French too', async () => {
      const basil = await plant('Basilic');
      const tasks = TestBed.inject(TaskService);
      const dialogs = TestBed.inject(PlantingDialogs);
      const confirmation = async () => {
        const answer = dialogs.remove(basil);
        await settled(() => !!document.querySelector('hortinis-remove-planting'));
        const wording = text(pane().querySelector('p'));
        await click(button(TestBed.inject(AppLanguage).text('cancel')));
        await answer;
        return wording;
      };

      await tasks.add(garden.id, generateUuidV7(), {
        title: 'Pincer',
        target: { kind: 'planting', plantingId: basil.id },
      });
      expect(await confirmation()).toBe('Its task will be removed too.');

      await tasks.add(garden.id, generateUuidV7(), {
        title: 'Récolter',
        target: { kind: 'planting', plantingId: basil.id },
      });
      for (const day of ['2026-06-13', '2026-06-14', '2026-06-15']) {
        await TestBed.inject(ActivityService).logWork(garden.id, generateUuidV7(), {
          work: { kind: 'watering' },
          target: { kind: 'planting', plantingId: basil.id },
          date: day as LocalDate,
        });
      }
      TestBed.inject(AppLanguage).select('fr');
      expect(await confirmation()).toBe(
        'Ses 3 entrées d’historique et 2 tâches seront aussi supprimées.',
      );
    });
  });
});
