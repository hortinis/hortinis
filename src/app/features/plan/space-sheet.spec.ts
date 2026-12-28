import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { GardenService } from '../garden/garden-service';
import { PlantingService } from '../planting/planting-service';
import { CropProjectService } from './crop-project-service';
import { SpaceService } from '../space/space-service';
import { type PlanSpace } from './garden-plan';
import { SpaceSheet, type SpaceSheetData, type SpaceSheetResult } from './space-sheet';

describe('SpaceSheet', () => {
  let database: HortinisDatabase;
  let space: PlanSpace;
  let gardenId: HortinisUuid;
  let result: SpaceSheetResult | 'open';

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const button = (name: string) =>
    Array.from(dialog().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    )!;

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Waits for a dialog loaded on demand. */
  async function until(done: () => boolean): Promise<void> {
    for (let index = 0; index < 100 && !done(); index++) {
      await stable();
    }
  }

  async function open(withSize = true): Promise<void> {
    result = 'open';
    const ref = TestBed.inject(MatDialog).open<SpaceSheet, SpaceSheetData, SpaceSheetResult>(
      SpaceSheet,
      { data: { gardenId, space, size: withSize ? { width: 12, length: 8 } : undefined } },
    );
    ref.afterClosed().subscribe((value) => (result = value));
    await stable();
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-space-sheet-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    const garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
    gardenId = garden.id;
    const created = await TestBed.inject(SpaceService).createSpace(garden.id, {
      name: 'North bed',
    });
    if (!created.ok) throw new Error(created.failure);
    space = {
      id: created.value.id,
      name: 'North bed',
      number: 4,
      growing: 2,
      rectangle: { x: 0.5, y: 0.5, width: 6, length: 1.2 },
    };
    const plantings = TestBed.inject(PlantingService);
    const ids: HortinisUuid[] = [];
    for (const [name, date] of [
      ['Spinach', '2026-03-02'],
      ['Radish', '2026-04-10'],
      ['Garlic', '2025-10-20'],
    ] as const) {
      const id = generateUuidV7();
      ids.push(id);
      await plantings.add(garden.id, id, {
        spaceId: space.id,
        crop: { source: 'own', name },
        start: 'sown',
        date: date as LocalDate,
      });
    }
    await plantings.clear(ids[2]!, '2026-05-01' as LocalDate);
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    database.close();
    await database.delete();
  });

  it('lists only what grows there now, then Move or resize and Open in the walk', async () => {
    await open();

    expect(text(dialog().querySelector('h2'))).toBe('North bed');
    expect(text(dialog().querySelector('.subtitle'))).toBe('On the plan · 6 × 1.2 m');
    expect(text(dialog().querySelector('.growing h3'))).toBe('Growing now 2');
    expect(Array.from(dialog().querySelectorAll('.row'), text)).toEqual([
      'Spinach Sown 2 March Clear',
      'Radish Sown 10 April Clear',
    ]);

    button('Move or resize').click();
    await stable();
    expect(result).toBe('place');
  });

  it('sets the sun at once and clears it, and says when it could not', async () => {
    await open();
    const field = dialog().querySelector('hortinis-sun-field')!;
    const shade = Array.from(field.querySelectorAll<HTMLElement>('[role="radio"]')).find(
      (radio) => text(radio) === 'Shade',
    )!;
    expect(text(field.querySelector('.unknown'))).toBe('Not known');

    vi.spyOn(TestBed.inject(SpaceService), 'setSun').mockRejectedValueOnce(new Error('quota'));
    shade.click();
    await stable();
    expect(text(field.querySelector('[role="alert"]'))).toBe('Could not save the sun. Try again.');
    expect(shade.ariaChecked).toBe('false');

    shade.click();
    await stable();
    expect((await database.space.get(space.id))?.sun).toBe('shade');
    expect(shade.ariaChecked).toBe('true');
    expect(field.querySelector('[role="alert"]')).toBeNull();

    button('Clear').click();
    await stable();
    expect((await database.space.get(space.id))?.sun).toBeUndefined();
    expect(result).toBe('open');
  });

  it('opens the space in the walk', async () => {
    await open();

    button('Open in the walk').click();
    await stable();
    expect(result).toBe('walk');
  });

  it('offers Put on plan for a space not on the plan, and nothing without a garden size', async () => {
    space = { ...space, rectangle: undefined };
    await open();
    expect(text(dialog().querySelector('.subtitle'))).toBe('Not on the plan');
    expect(button('Put on plan')).toBeDefined();
    TestBed.inject(MatDialog).closeAll();
    await stable();

    await open(false);
    expect(button('Put on plan')).toBeUndefined();
  });

  it('plans a crop here', async () => {
    await open();

    button('Plan a crop here').click();
    await stable();
    expect(result).toBe('plan');
  });

  it('lists the projects planned here and opens one', async () => {
    const created = await TestBed.inject(CropProjectService).create(gardenId, generateUuidV7(), {
      spaceId: space.id,
      crop: { source: 'own', name: 'French bean' },
      start: 'sown',
      window: { start: '2026-05-10' as LocalDate, end: '2026-05-31' as LocalDate },
      wait: true,
    });
    if (!created.ok) throw new Error(created.failure);
    await open();

    const planned = dialog().querySelector('.planned')!;
    expect(text(planned.querySelector('h3'))).toBe('Planned here 1');
    expect(text(planned.querySelector('.row__open'))).toBe(
      'French bean Sow · 10–31 May Waiting for: Spinach and Radish',
    );
    planned.querySelector<HTMLElement>('.row__open')!.click();
    await stable();
    expect(result).toEqual({ project: expect.objectContaining({ spaceName: 'North bed' }) });
  });

  it('clears a planting with its day, and it leaves the list', async () => {
    await open();

    dialog().querySelector<HTMLElement>('button[aria-label="Clear Spinach"]')!.click();
    await until(
      () => !!text(document.body.querySelectorAll('mat-dialog-container')[1]?.querySelector('h2')),
    );
    const clearDialog = document.body.querySelectorAll('mat-dialog-container')[1]!;
    expect(text(clearDialog.querySelector('h2'))).toBe('Clear Spinach');
    Array.from(clearDialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => text(element) === 'Clear')!
      .click();
    await stable();

    expect(Array.from(dialog().querySelectorAll('.growing .row'), text)).toEqual([
      'Radish Sown 10 April Clear',
    ]);
    expect(text(document.body.querySelector('.hortinis-snackbar'))).toContain('Spinach cleared.');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Clear Radish');
  });
});
