import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { Device } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { GardenService } from '../garden/garden-service';
import { SpaceService } from '../space/space-service';
import { PlanDialogs } from './plan-dialogs';

describe('SunSheet', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let closed: boolean;
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const fields = () => Array.from(dialog().querySelectorAll('hortinis-sun-field'));
  const radio = (field: number, name: string) =>
    Array.from(fields()[field]!.querySelectorAll<HTMLElement>('[role="radio"]')).find(
      (element) => text(element) === name,
    )!;
  const stored = async () => (await database.space.toArray()).map(({ name, sun }) => [name, sun]);

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function open(): Promise<void> {
    closed = false;
    void TestBed.inject(PlanDialogs)
      .sun(gardenId)
      .then(() => (closed = true));
    for (let index = 0; index < 100 && !dialog()?.querySelector('hortinis-sun-field'); index++) {
      await stable();
    }
  }

  beforeEach(async () => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-sun-sheet-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    for (const name of ['East bed', 'North bed']) {
      await TestBed.inject(SpaceService).createSpace(gardenId, { name });
    }
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    await stable();
    vi.restoreAllMocks();
    database.close();
    await database.delete();
  });

  it('lists every space in walk order and saves each choice at once', async () => {
    await open();
    expect(document.activeElement).toBe(dialog().querySelector('h2'));
    expect(fields().map((field) => text(field.querySelector('h3')))).toEqual([
      'East bed',
      'North bed',
    ]);

    radio(0, 'Full sun').click();
    radio(1, 'Shade').click();
    await stable();
    expect(await stored()).toEqual([
      ['East bed', 'full-sun'],
      ['North bed', 'shade'],
    ]);

    fields()[1]!.querySelector<HTMLElement>('.head button')!.click();
    await stable();
    expect(await stored()).toEqual([
      ['East bed', 'full-sun'],
      ['North bed', undefined],
    ]);

    Array.from(dialog().querySelectorAll<HTMLElement>('button'))
      .find((element) => text(element) === 'Done')!
      .click();
    await stable();
    expect(closed).toBe(true);
  });

  it('says which space could not be saved', async () => {
    vi.spyOn(TestBed.inject(SpaceService), 'setSun').mockRejectedValueOnce(new Error('quota'));
    await open();
    radio(1, 'Shade').click();
    await stable();

    expect(fields().map((field) => !!field.querySelector('[role="alert"]'))).toEqual([false, true]);
    expect(radio(1, 'Shade').ariaChecked).toBe('false');
    radio(1, 'Shade').click();
    await stable();
    expect(fields()[1]!.querySelector('[role="alert"]')).toBeNull();
    expect(radio(1, 'Shade').ariaChecked).toBe('true');
  });

  it('does not show an earlier failure when it opens again', async () => {
    vi.spyOn(TestBed.inject(SpaceService), 'setSun').mockRejectedValueOnce(new Error('quota'));
    await open();
    radio(1, 'Shade').click();
    await stable();
    expect(dialog().querySelector('[role="alert"]')).not.toBeNull();

    TestBed.inject(MatDialog).closeAll();
    await stable();
    await open();
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
  });

  it('has a Close button on a phone only', async () => {
    await open();
    expect(dialog().querySelector('button[aria-label="Close"]')).not.toBeNull();
    wide.set(true);
    await stable();
    expect(dialog().querySelector('button[aria-label="Close"]')).toBeNull();
  });
});
