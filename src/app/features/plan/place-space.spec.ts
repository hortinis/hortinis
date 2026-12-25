import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { GardenService } from '../garden/garden-service';
import { type Rectangle } from '../space';
import { SpaceService } from '../space/space-service';
import { type PlanSpace } from './garden-plan';
import { PlaceSpace, type PlaceSpaceData, type PlaceSpaceResult } from './place-space';

describe('PlaceSpace', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let spaces: PlanSpace[];
  let ref: MatDialogRef<PlaceSpace, PlaceSpaceResult>;
  let result: PlaceSpaceResult | 'open';

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const all = (selector: string) => Array.from(dialog().querySelectorAll<HTMLElement>(selector));
  const button = (name: string) =>
    all('button').find((element) => text(element) === name) as HTMLButtonElement;
  const inputs = () =>
    Array.from(dialog().querySelectorAll<HTMLInputElement>('hortinis-placement-fields input'));
  const shape = () => dialog().querySelector<SVGGElement>('g.space--edited')!;
  const alert = () => text(dialog().querySelector('.place-alert'));
  const errors = () => all('mat-error').map(text);

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function stored(id: string): Promise<Rectangle | undefined> {
    return (await database.space.get(id))?.rectangle;
  }

  async function open(name: string, start?: Rectangle): Promise<void> {
    const space = spaces.find((item) => item.name === name)!;
    result = 'open';
    ref = TestBed.inject(MatDialog).open<PlaceSpace, PlaceSpaceData, PlaceSpaceResult>(PlaceSpace, {
      data: {
        gardenId,
        size: { width: 12, length: 8 },
        space,
        spaces,
        start: start ?? space.rectangle ?? { x: 5.5, y: 4.5, width: 2, length: 1 },
      },
    });
    ref.afterClosed().subscribe((value) => (result = value));
    await stable();
  }

  async function type(values: string[]): Promise<void> {
    for (const [index, value] of values.entries()) {
      const input = inputs()[index]!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    await stable();
  }

  function key(target: Element, key: string, options: KeyboardEventInit = {}): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-place-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    const garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
    gardenId = garden.id;
    await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
    const service = TestBed.inject(SpaceService);
    spaces = [];
    for (const [index, name] of ['East bed', 'North bed', 'Raspberry row'].entries()) {
      const created = await service.createSpace(gardenId, { name });
      if (!created.ok) throw new Error(created.failure);
      spaces.push({ id: created.value.id, name, number: index + 1, growing: 0 });
    }
    const east: Rectangle = { x: 9.5, y: 0.5, width: 2, length: 7 };
    const north: Rectangle = { x: 0.5, y: 0.5, width: 6, length: 1.2 };
    await service.placeSpace(gardenId, spaces[0]!.id, east);
    await service.placeSpace(gardenId, spaces[1]!.id, north);
    spaces[0]!.rectangle = east;
    spaces[1]!.rectangle = north;
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    database.close();
    await database.delete();
  });

  it('starts where it is given, shows the measurements and saves them', async () => {
    await open('Raspberry row');

    expect(text(dialog().querySelector('h2'))).toBe('Place Raspberry row');
    expect(dialog().querySelector('.sheet__head button')?.getAttribute('aria-label')).toBe('Close');
    expect(inputs().map((input) => input.value)).toEqual(['5.5', '4.5', '2', '1']);
    expect(button('Remove from plan')).toBeUndefined();

    button('Save').click();
    await stable();

    expect(result).toEqual({ kind: 'placed' });
    expect(await stored(spaces[2]!.id)).toEqual({ x: 5.5, y: 4.5, width: 2, length: 1 });
  });

  it('gives the same result by pointer, by keyboard and by numbers', async () => {
    const target: Rectangle = { x: 6.5, y: 4, width: 2.5, length: 1.5 };
    const start: Rectangle = { x: 5.5, y: 4.5, width: 2, length: 1 };

    // By keyboard alone: arrows move 0.1 m, Shift + arrows 1 m, Alt + arrows resize.
    await open('Raspberry row', start);
    key(shape(), 'ArrowRight', { shiftKey: true });
    for (let index = 0; index < 5; index++) key(shape(), 'ArrowUp');
    for (let index = 0; index < 5; index++) key(shape(), 'ArrowRight', { altKey: true });
    for (let index = 0; index < 5; index++) key(shape(), 'ArrowDown', { altKey: true });
    await stable();
    expect(inputs().map((input) => input.value)).toEqual(['6.5', '4', '2.5', '1.5']);
    key(shape(), 'Enter');
    await stable();
    expect(await stored(spaces[2]!.id)).toEqual(target);

    // By numbers.
    await TestBed.inject(SpaceService).removeFromPlan(gardenId, spaces[2]!.id);
    await open('Raspberry row', start);
    await type(['6.5', '4', '2.5', '1.5']);
    button('Save').click();
    await stable();
    expect(await stored(spaces[2]!.id)).toEqual(target);

    // By pointer: the editor's 320 px fallback width, less 26 px of left ruler, 4 of padding
    // and 30 for the handle, gives 260 / 12 px a metre, from x = 28 and y = 20.
    await TestBed.inject(SpaceService).removeFromPlan(gardenId, spaces[2]!.id);
    await open('Raspberry row', start);
    const metre = 260 / 12;
    const at = (x: number, y: number, type: string, element: Element) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          clientX: 28 + x * metre,
          clientY: 20 + y * metre,
          bubbles: true,
          pointerId: 1,
          isPrimary: true,
        }),
      );
    const svg = dialog().querySelector('hortinis-plan-editor svg')!;
    at(6, 5, 'pointerdown', shape());
    at(7, 4.5, 'pointermove', svg);
    at(0, 0, 'pointerup', svg);
    await stable();
    at(8.5, 5, 'pointerdown', dialog().querySelector('g.corner')!);
    at(9, 5.5, 'pointermove', svg);
    at(0, 0, 'pointerup', svg);
    await stable();
    expect(inputs().map((input) => input.value)).toEqual(['6.5', '4', '2.5', '1.5']);
    button('Save').click();
    await stable();
    expect(await stored(spaces[2]!.id)).toEqual(target);
  });

  it('names the space it overlaps and says when it goes outside, saving nothing', async () => {
    await open('Raspberry row');
    await type(['5.5', '4.6', '4.5', '0.6']);

    expect(alert()).toBe('Overlaps East bed. Move it or make it smaller.');
    expect(dialog().querySelector('g[data-space="' + spaces[0]!.id + '"]')?.classList).toContain(
      'space--error',
    );

    await type(['11', '7.6', '2', '0.6']);
    expect(alert()).toBe(
      'Goes past the right edge of the garden (12 m). Move it left or make it narrower. ' +
        'Goes past the bottom edge of the garden (8 m). Move it up or make it shorter.',
    );

    button('Save').click();
    await stable();
    expect(document.activeElement).toBe(dialog().querySelector('.place-alert'));
    expect(result).toBe('open');
    expect(await stored(spaces[2]!.id)).toBeUndefined();
  });

  it('puts each number error beside its field and focuses the first', async () => {
    await open('Raspberry row');
    await type(['5,5', '', '0', '1.2.3']);

    button('Save').click();
    await stable();

    expect(errors()).toEqual([
      'Enter 0 or more, like 1.5.',
      'Enter a width above 0, like 0.6.',
      'Enter a number in metres, like 1.2.',
    ]);
    expect(document.activeElement).toBe(inputs()[1]);
    expect(result).toBe('open');
  });

  it('says in French that it overlaps, and reads a decimal comma', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open('Raspberry row');
    await type(['5,5', '4,6', '4,5', '0,6']);

    expect(alert()).toBe('Chevauche un autre espace : East bed. Déplacez-le ou réduisez-le.');
    expect(text(dialog().querySelector('h2'))).toBe('Placer : Raspberry row');
  });

  it('takes a drawn space off the plan and gives back its rectangle for Undo', async () => {
    await open('North bed');

    button('Remove from plan').click();
    await stable();

    expect(result).toEqual({
      kind: 'removed',
      rectangle: { x: 0.5, y: 0.5, width: 6, length: 1.2 },
    });
    expect(await stored(spaces[1]!.id)).toBeUndefined();
  });

  it('writes once when Save is tapped twice', async () => {
    const place = vi.spyOn(TestBed.inject(SpaceService), 'placeSpace');
    await open('Raspberry row');

    button('Save').click();
    button('Save').click();
    await stable();

    expect(place).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ kind: 'placed' });
  });

  it('keeps the measurements and offers Try again when the write fails', async () => {
    vi.spyOn(TestBed.inject(SpaceService), 'placeSpace').mockRejectedValueOnce(new Error('quota'));
    await open('Raspberry row');
    await type(['1', '3', '2', '1']);

    button('Save').click();
    await stable();

    expect(alert()).toBe('Could not save the position. Your measurements are kept.');
    expect(inputs().map((input) => input.value)).toEqual(['1', '3', '2', '1']);
    button('Try again').click();
    await stable();
    expect(result).toEqual({ kind: 'placed' });
  });

  it('keeps focus in the field Enter was pressed in while saving and after a failure', async () => {
    let finish: () => void = () => undefined;
    vi.spyOn(TestBed.inject(SpaceService), 'placeSpace').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: false, failure: 'space-unavailable' });
        }),
    );
    await open('Raspberry row');
    const width = inputs()[2]!;
    width.focus();

    dialog().querySelector('form')!.requestSubmit();
    await stable();
    expect(inputs().every((input) => input.readOnly)).toBe(true);
    expect(document.activeElement).toBe(width);

    finish();
    await stable();
    expect(alert()).toBe('Could not save the position. Your measurements are kept.');
    expect(inputs().some((input) => input.readOnly)).toBe(false);
    expect(document.activeElement).toBe(width);
  });
});
