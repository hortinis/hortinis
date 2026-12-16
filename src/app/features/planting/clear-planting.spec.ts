import 'fake-indexeddb/auto';
import { ApplicationRef, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { GardenService } from '../garden/garden-service';
import { CropProjectService } from '../plan/crop-project-service';
import { type Planting } from '../planting';
import { SpaceService } from '../space/space-service';
import { TaskService } from '../task/task-service';
import { type ClearPlantingResult } from './clear-planting';
import { PlantingDialogs } from './planting-dialogs';
import { PlantingService } from './planting-service';

describe('Clear planting', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let spaceId: HortinisUuid;
  let spinach: Planting;
  let cleared: Promise<ClearPlantingResult | undefined>;

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container');
  const button = (name: string, root: ParentNode = dialog()!) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    );
  const snackBar = () => document.body.querySelector<HTMLElement>('mat-snack-bar-container');

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function until(done: () => boolean | Promise<boolean>): Promise<void> {
    for (let index = 0; index < 100 && !(await done()); index++) {
      await stable();
    }
    expect(await done()).toBe(true);
  }

  async function open(planting: Planting = spinach): Promise<void> {
    cleared = TestBed.inject(PlantingDialogs).clear(planting, 'North bed');
    await until(() => !!text(dialog()?.querySelector('h2')));
  }

  const stored = async () =>
    (await database.table('planting').get(spinach.id)) as { clearedOn?: string } | undefined;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-clear-planting-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) },
        { provide: Device, useValue: { wide: signal(false) } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    const space = await TestBed.inject(SpaceService).createSpace(gardenId, { name: 'North bed' });
    if (!space.ok) throw new Error(space.failure);
    spaceId = space.value.id;
    const added = await TestBed.inject(PlantingService).add(gardenId, generateUuidV7(), {
      spaceId,
      crop: { source: 'own', name: 'Spinach' },
      start: 'sown',
      date: '2026-03-02' as LocalDate,
    });
    if (!added.ok) throw new Error(added.failure);
    spinach = added.value;
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    await stable();
    database.close();
    await database.delete();
  });

  it('clears on today by default and Undo puts it back', async () => {
    await open();

    expect(text(dialog()!.querySelector('h2'))).toBe('Clear Spinach');
    expect(text(dialog()!.querySelector('.sub'))).toBe('North bed · Sown 2 March');
    expect(text(dialog()!.querySelector('.intro'))).toBe(
      'Record that this planting has finished. It leaves the walk and the plan; its history stays.',
    );
    button('Clear')!.click();

    expect(await cleared).toEqual({ day: '2026-05-12', ready: [] });
    expect((await stored())?.clearedOn).toBe('2026-05-12');
    await until(() => text(snackBar()) === 'Spinach cleared. Undo');

    button('Undo', snackBar()!)!.click();
    await until(async () => (await stored())?.clearedOn === undefined);
  });

  it('offers no day before its start', async () => {
    const added = await TestBed.inject(PlantingService).add(gardenId, generateUuidV7(), {
      spaceId,
      crop: { source: 'own', name: 'Radish' },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
    if (!added.ok) throw new Error(added.failure);
    await open(added.value);

    expect(button('Yesterday')!.disabled).toBe(true);
    expect(button('Today')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('says how many open tasks it hides', async () => {
    for (const title of ['Thin out', 'Water']) {
      await TestBed.inject(TaskService).add(gardenId, generateUuidV7(), {
        title,
        target: { kind: 'planting', plantingId: spinach.id },
      });
    }
    await open();

    expect(text(dialog()!.querySelector('.note'))).toBe(
      'Its 2 open tasks leave Tasks while it is cleared.',
    );
  });

  it('says which crop project it made ready', async () => {
    await TestBed.inject(CropProjectService).create(gardenId, generateUuidV7(), {
      spaceId,
      crop: { source: 'own', name: 'French bean' },
      start: 'sown',
      wait: true,
    });
    await open();
    button('Clear')!.click();

    expect((await cleared)?.ready).toHaveLength(1);
    await until(() => text(snackBar()) === 'Spinach cleared. French bean is ready. Undo');
  });

  it('says when several crop projects are ready, in English and French', async () => {
    for (const name of ['French bean', 'Radish']) {
      await TestBed.inject(CropProjectService).create(gardenId, generateUuidV7(), {
        spaceId,
        crop: { source: 'own', name },
        start: 'sown',
        wait: true,
      });
    }
    await open();
    button('Clear')!.click();
    await cleared;
    await until(
      () => text(snackBar()) === 'Spinach cleared. French bean and Radish are ready. Undo',
    );

    button('Undo', snackBar()!)!.click();
    await until(async () => (await stored())?.clearedOn === undefined);
    TestBed.inject(AppLanguage).select('fr');
    await open();
    button('Terminer')!.click();
    await cleared;
    await until(
      () => text(snackBar()) === 'Terminée : Spinach. Prêts : French bean et Radish. Annuler',
    );
  });

  it('refuses a day after today', async () => {
    await open();
    const sheet = TestBed.inject(MatDialog).openDialogs[0]!.componentInstance as unknown as {
      model: WritableSignal<{ day: LocalDate }>;
    };
    sheet.model.set({ day: '2026-05-13' as LocalDate });
    await stable();
    button('Clear')!.click();
    await stable();

    // The calendar offers no later day; a day set otherwise is refused and nothing is written.
    expect(text(dialog()!.querySelector('mat-error'))).toBe(
      'Choose a day from Mon 2 March (its start) to today.',
    );
    expect((await stored())?.clearedOn).toBeUndefined();
  });

  it('changes the day of a cleared planting, and Undo goes back to the day it had', async () => {
    await TestBed.inject(PlantingService).clear(spinach.id, '2026-05-01' as LocalDate);
    await open({ ...spinach, cleared: '2026-05-01' as LocalDate });

    expect(dialog()!.querySelector('.intro')).toBeNull();
    button('Today')!.click();
    await stable();
    button('Save')!.click();
    expect((await cleared)?.day).toBe('2026-05-12');
    expect((await stored())?.clearedOn).toBe('2026-05-12');

    await until(() => !!snackBar());
    button('Undo', snackBar()!)!.click();
    await until(async () => (await stored())?.clearedOn === '2026-05-01');
  });

  it('reads in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open();

    expect(text(dialog()!.querySelector('h2'))).toBe('Terminer : Spinach');
    expect(button('Terminer')).toBeDefined();
    button('Terminer')!.click();
    await cleared;
    await until(() => text(snackBar()) === 'Terminée : Spinach. Annuler');
  });
});
