import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type CropProject } from '../crop-project';
import { GardenService } from '../garden/garden-service';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { PlantingService } from '../planting/planting-service';
import { SpaceService } from '../space/space-service';
import { CropProjectService } from './crop-project-service';
import { ProjectForm, type ProjectFormData } from './project-form';

describe('ProjectForm', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let west: HortinisUuid;
  let north: HortinisUuid;
  let result: CropProject | undefined | 'open';
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const query = <T extends Element = HTMLElement>(selector: string) =>
    dialog().querySelector<T>(selector);
  const button = (name: string) =>
    Array.from(dialog().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    );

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
  }

  async function open(data: Partial<ProjectFormData> = {}): Promise<void> {
    result = 'open';
    const ref = TestBed.inject(MatDialog).open<ProjectForm, ProjectFormData, CropProject>(
      ProjectForm,
      sheetDialogConfig(wide(), { gardenId, ...data }),
    );
    ref.afterClosed().subscribe((value) => (result = value));
    await stable();
  }

  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.dispatchEvent(new FocusEvent('focusin'));
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  /** Opens a date field's calendar and picks a day of the month it shows. */
  async function pickDay(field: string, day: number): Promise<void> {
    query<HTMLInputElement>(`hortinis-window-date-field.${field} input`)!.click();
    await stable();
    const cell = Array.from(
      document.body.querySelectorAll<HTMLElement>('.mat-calendar-body-cell'),
    ).find((element) => text(element) === String(day))!;
    cell.click();
    await stable();
  }

  function install(files: Map<string, Buffer>): Promise<void> {
    return TestBed.inject(CatalogPreviewService).import(
      [...files].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  const projectCount = () => database.table('cropProject').count();

  beforeEach(async () => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-project-form-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
    const spaces = TestBed.inject(SpaceService);
    for (const name of ['West bed', 'North bed']) {
      const created = await spaces.createSpace(gardenId, { name });
      if (!created.ok) throw new Error(created.failure);
      if (name === 'West bed') {
        west = created.value.id;
      } else {
        north = created.value.id;
      }
    }
    await spaces.placeSpace(gardenId, west, { x: 1, y: 3, width: 3, length: 1.5 });
    for (const name of ['Spinach', 'Radish']) {
      await TestBed.inject(PlantingService).add(gardenId, generateUuidV7(), {
        spaceId: north,
        crop: { source: 'own', name },
        start: 'sown',
        date: '2026-03-02' as LocalDate,
      });
    }
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    await stable();
    database.close();
    await database.delete();
  });

  it('plans an own crop without a catalog, with No date yet', async () => {
    await open({ spaceId: west });

    expect(text(query('h2'))).toBe('Plan a crop');
    expect(text(query('hortinis-catalog-windows'))).toBe(
      'No plant catalog is installed, so there are no sowing or planting windows to show. You can still plan the crop.',
    );
    await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Broad bean');
    expect(text(query('hortinis-catalog-windows'))).toBe(
      '“Broad bean” is your own crop name, so the catalog has no windows for it.',
    );
    query<HTMLInputElement>('.no-date input')!.click();
    await stable();
    button('Save project')!.click();
    await until(() => result !== 'open');

    const saved = result as CropProject;
    expect(saved.crop).toEqual({ source: 'own', name: 'Broad bean' });
    expect(saved.spaceId).toBe(west);
    expect(saved.start).toBe('sown');
    expect(saved.window).toBeUndefined();
    expect(saved.waitFor).toBeUndefined();
  });

  it('refuses a missing crop and start and a reversed window, with focus on the first problem', async () => {
    await open({ spaceId: west });

    button('Save project')!.click();
    await stable();
    expect(Array.from(dialog().querySelectorAll('mat-error'), text)).toEqual([
      'Choose a crop, or type your own name.',
      'Enter a start, or tick No date yet.',
      'Enter an end, or tick No date yet.',
    ]);
    expect(document.activeElement).toBe(query('hortinis-crop-fields input'));

    await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Broad bean');
    await pickDay('start', 20);
    await pickDay('end', 10);
    button('Save project')!.click();
    await stable();
    expect(Array.from(dialog().querySelectorAll('mat-error'), text)).toEqual([
      'The end must be on or after the start.',
    ]);
    expect(document.activeElement).toBe(query('hortinis-window-date-field.end input'));
    expect(await projectCount()).toBe(0);

    await pickDay('end', 31);
    button('Save project')!.click();
    await until(() => result !== 'open');
    expect((result as CropProject).window).toEqual({ start: '2026-05-20', end: '2026-05-31' });
  });

  it('names the plantings the wait would freeze, and has nothing to wait for in an empty space', async () => {
    await open({ spaceId: north });

    expect(text(query('.row'))).toBe(
      'Wait until this space is clear North bed has Spinach and Radish now. The project waits until you clear them.',
    );
    expect(query('mat-slide-toggle button')?.hasAttribute('disabled')).toBe(false);
    expect(text(dialog().querySelectorAll('.row')[1])).toBe(
      'Point on the plan (optional) North bed isn’t on the plan, so there is no point to choose.',
    );
    expect(button('Choose point')).toBeUndefined();

    query<HTMLElement>('mat-slide-toggle button')!.click();
    await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'French bean');
    query<HTMLInputElement>('.no-date input')!.click();
    await stable();
    button('Save project')!.click();
    await until(() => result !== 'open');
    expect((result as CropProject).waitFor).toHaveLength(2);
  });

  it('saves no wait once the space is empty and its switch is off', async () => {
    await open({ spaceId: north });
    query<HTMLElement>('mat-slide-toggle button')!.click();
    await stable();
    await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'French bean');
    query<HTMLInputElement>('.no-date input')!.click();

    // Another tab clears what grows there while the form is open.
    const plantings = TestBed.inject(PlantingService);
    const read = TestBed.runInInjectionContext(() => plantings.plantings(() => north));
    await until(() => (read.value()?.length ?? 0) === 2);
    for (const planting of read.value()!) {
      await plantings.clear(planting.id, '2026-05-12' as LocalDate);
    }
    await until(() => query('mat-slide-toggle button')?.hasAttribute('disabled') === true);

    button('Save project')!.click();
    await until(() => result !== 'open');
    expect((result as CropProject).waitFor).toBeUndefined();
  });

  it('offers a point only on a drawn space, and Wait is off for an empty one', async () => {
    await open({ spaceId: west });

    expect(text(query('.row'))).toBe(
      'Wait until this space is clear West bed is empty now, so there is nothing to wait for.',
    );
    expect(query('mat-slide-toggle button')?.hasAttribute('disabled')).toBe(true);
    expect(text(dialog().querySelectorAll('.row')[1])).toBe(
      'Point on the plan (optional) Not set · the whole space Choose point',
    );
  });

  it('draws what grows in each space on the point chooser’s plan', async () => {
    await TestBed.inject(SpaceService).placeSpace(gardenId, north, {
      x: 1,
      y: 1,
      width: 3,
      length: 1.5,
    });
    await open({ spaceId: west });
    button('Choose point')!.click();
    await until(() => !!document.body.querySelector('hortinis-project-point g.space'));

    const shape = (id: string) =>
      document.body.querySelector(`hortinis-project-point g.space[data-space="${id}"]`)!;
    expect(shape(north).classList).not.toContain('space--empty');
    expect(shape(west).classList).toContain('space--empty');
  });

  it('writes once when Save is tapped twice', async () => {
    await open({ spaceId: west });
    await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Broad bean');
    query<HTMLInputElement>('.no-date input')!.click();
    await stable();

    const save = button('Save project')!;
    save.click();
    save.click();
    await until(() => result !== 'open');
    await stable();
    expect(await projectCount()).toBe(1);
  });

  it('changes a project, keeping its fields', async () => {
    const created = await TestBed.inject(CropProjectService).create(gardenId, generateUuidV7(), {
      spaceId: west,
      crop: { source: 'own', name: 'Cucumber' },
      variety: { source: 'own', name: 'Marketmore' },
      start: 'planted',
      window: { start: '2026-05-01' as LocalDate, end: '2026-05-20' as LocalDate },
      wait: false,
    });
    if (!created.ok) throw new Error(created.failure);
    await open({ project: created.value });

    expect(text(query('h2'))).toBe('Change crop project');
    const [crop, variety] = Array.from(
      dialog().querySelectorAll<HTMLInputElement>('hortinis-crop-fields input'),
    );
    expect([crop?.value, variety?.value]).toEqual(['Cucumber', 'Marketmore']);
    expect(query('mat-button-toggle.mat-button-toggle-checked')?.textContent).toContain('Plant');
    expect(
      Array.from(
        dialog().querySelectorAll<HTMLInputElement>('hortinis-window-date-field input'),
        (input) => input.value,
      ),
    ).toEqual(['Fri 1 May', 'Wed 20 May']);
  });

  it('says in French what is wrong', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open({ spaceId: west });

    expect(text(query('h2'))).toBe('Prévoir une culture');
    button('Enregistrer le projet')!.click();
    await stable();
    expect(text(dialog().querySelector('mat-error'))).toBe(
      'Choisissez une culture ou saisissez votre propre nom.',
    );
  });

  describe('with a catalog', () => {
    beforeEach(async () => {
      await install(previewFixture({ gardenPlan: true }));
    });

    it('shows every catalog window as written, with its scope, source and review status', async () => {
      await open({ spaceId: west });
      await until(() => !!query('hortinis-crop-fields mat-icon[svgIcon="hortinis:search"]'));
      await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Plan crop');
      const option = Array.from(document.body.querySelectorAll<HTMLElement>('mat-option')).find(
        (element) => text(element).startsWith('Plan crop'),
      )!;
      option.click();
      await until(() => !!query('.window'));

      const windows = query('hortinis-catalog-windows')!;
      expect(text(windows.querySelector('h3'))).toBe('Sowing and planting windows · 5 windows');
      const first = windows.querySelector('.window')!;
      expect(text(first.querySelector('.window__action'))).toBe('Sow indoors or under cover');
      expect(text(first.querySelector('.window__when'))).toBe('15 March to 16 April');
      expect(text(first.querySelector('.window__place'))).toBe(
        'France (Bordeaux) · Indoors or under cover',
      );
      expect(text(first.querySelector('.window__scope'))).toBe('Crop · Plan crop');
      expect(text(first.querySelector('.source'))).toContain('Curator accepted');
      expect(text(first.querySelector('.source'))).toContain('Catalog 1.0.0');
      const conditional = Array.from(windows.querySelectorAll('.window')).find((element) =>
        text(element).includes('When these conditions are met:'),
      )!;
      expect(Array.from(conditional.querySelectorAll('li'), text)).toContain(
        'Air temperature reliably above 12 °C.',
      );
      expect(text(windows.querySelector('.window:last-child .window__scope'))).toBe(
        'Broader crop · Plan family',
      );
    });
    it('opens the growing guide of the chosen crop and keeps the form', async () => {
      await open({ spaceId: west });
      await until(() => !!query('hortinis-crop-fields mat-icon[svgIcon="hortinis:search"]'));
      expect(query('hortinis-guide-link')).toBeNull();
      await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Plan crop');
      Array.from(document.body.querySelectorAll<HTMLElement>('mat-option'))
        .find((element) => text(element).startsWith('Plan crop'))!
        .click();
      await until(() => !!query('hortinis-guide-link'));

      query('hortinis-guide-link button')!.click();
      // The guide is a second dialog, above the form's.
      const guide = () => document.body.querySelector<HTMLElement>('hortinis-growing-guide');
      await until(() => !!text(guide()?.querySelector('#guide-name')));
      expect(text(guide()!.querySelector('#guide-name'))).toBe('Plan crop');
      guide()!.querySelector<HTMLElement>('[aria-label="Back"]')!.click();
      await until(() => !guide());
      expect(guide()).toBeNull();

      expect(query<HTMLInputElement>('hortinis-crop-fields input')!.value).toBe('Plan crop');
      expect(result).toBe('open');
    });

    it('heads the catalog windows in French as the design says', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await open({ spaceId: west });
      await until(() => !!query('hortinis-crop-fields mat-icon[svgIcon="hortinis:search"]'));
      await type(query<HTMLInputElement>('hortinis-crop-fields input')!, 'Culture');
      Array.from(document.body.querySelectorAll<HTMLElement>('mat-option'))
        .find((element) => text(element).startsWith('Culture prévue'))!
        .click();
      await until(() => !!query('.window'));

      expect(text(query('hortinis-catalog-windows h3'))).toBe('Semis et plantation · 5 périodes');
    });
  });
});
