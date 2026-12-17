import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type GardenSize as Size } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type PlanSpace } from './garden-plan';
import { GardenSize, type GardenSizeData, type GardenSizeResult, readSize } from './garden-size';

const east: PlanSpace = {
  id: 'east' as HortinisUuid,
  name: 'East bed',
  number: 1,
  growing: 4,
  rectangle: { x: 9.5, y: 0.5, width: 2, length: 7 },
};
const north: PlanSpace = {
  id: 'north' as HortinisUuid,
  name: 'North bed',
  number: 2,
  growing: 2,
  rectangle: { x: 0.5, y: 0.5, width: 10, length: 1.2 },
};
const drawn = [east, north].map(({ id, name, rectangle }) => ({ id, name, rectangle: rectangle! }));

describe('readSize', () => {
  const language = () => TestBed.inject(AppLanguage);

  afterEach(() => language().select('en'));

  it.each([
    ['12', '8', { width: 12, length: 8 }],
    ['12.5', '7,25', { width: 12.5, length: 7.25 }],
    [' 0.01 ', '1', { width: 0.01, length: 1 }],
  ])('reads %j × %j', (width, length, size) => {
    expect(readSize(language(), { width, length }, [])).toEqual({ size });
  });

  it.each([
    ['', '8', 'width', 'Enter a width above 0, like 12.5.'],
    ['0', '8', 'width', 'Enter a width above 0, like 12.5.'],
    ['0.004', '8', 'width', 'Enter a width above 0, like 12.5.'],
    ['12', '', 'length', 'Enter a length above 0, like 8.'],
    ['-3', '8', 'width', 'Enter a number in metres, like 12.5.'],
    ['12', '8m', 'length', 'Enter a number in metres, like 12.5.'],
    ['NaN', '8', 'width', 'Enter a number in metres, like 12.5.'],
  ])('refuses %j × %j', (width, length, field, message) => {
    expect(readSize(language(), { width, length }, [])).toEqual({ errors: [{ field, message }] });
  });

  it('names the drawn spaces a smaller size leaves outside, with the size they need', () => {
    expect(readSize(language(), { width: '11', length: '8' }, drawn)).toEqual({
      errors: [
        {
          field: 'width',
          message:
            'East bed reaches 11.5 m from the left. Enter at least 11.5 m, or move it first.',
        },
      ],
    });
    expect(readSize(language(), { width: '9', length: '1' }, drawn)).toEqual({
      errors: [
        {
          field: 'width',
          message:
            'East bed and North bed reach 11.5 m from the left. Enter at least 11.5 m, or move them first.',
        },
        {
          field: 'length',
          message:
            'East bed and North bed reach 7.5 m from the top. Enter at least 7.5 m, or move them first.',
        },
      ],
    });
    expect(readSize(language(), { width: '11.5', length: '7.5' }, drawn)).toEqual({
      size: { width: 11.5, length: 7.5 },
    });
  });

  it('names the spaces beside a number error, width first', () => {
    const read = readSize(language(), { width: '9', length: '8m' }, drawn);
    expect('errors' in read && read.errors.map(({ field }) => field)).toEqual(['width', 'length']);
  });

  it('writes the messages in French', () => {
    language().select('fr');
    expect(readSize(language(), { width: '9', length: 'huit' }, [drawn[0]!])).toEqual({
      errors: [
        {
          field: 'width',
          message:
            'East bed va jusqu’à 11,5 m du bord gauche. Saisissez au moins 11,5 m, ou déplacez-le d’abord.',
        },
        { field: 'length', message: 'Saisissez un nombre en mètres, par exemple 12,5.' },
      ],
    });
  });
});

describe('GardenSize', () => {
  let setSize: ReturnType<typeof vi.fn>;
  let result: GardenSizeResult | 'open';

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const inputs = () => Array.from(dialog().querySelectorAll<HTMLInputElement>('input'));
  const button = (name: string) =>
    Array.from(dialog().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    )!;
  const errors = () => Array.from(dialog().querySelectorAll('mat-error'), text);

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function open(size?: Size): Promise<void> {
    result = 'open';
    const ref = TestBed.inject(MatDialog).open<GardenSize, GardenSizeData, GardenSizeResult>(
      GardenSize,
      { data: { gardenId: 'garden' as HortinisUuid, gardenName: 'Home', size, spaces: [east] } },
    );
    ref.afterClosed().subscribe((value) => (result = value));
    await stable();
  }

  async function type(width: string, length: string): Promise<void> {
    for (const [index, value] of [width, length].entries()) {
      const input = inputs()[index]!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    await stable();
  }

  beforeEach(() => {
    setSize = vi.fn(async () => ({ ok: true, value: {} }));
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: GardenService, useValue: { setSize } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
  });

  it('shows the current size and saves a new one', async () => {
    await open({ width: 12, length: 8 });

    expect(text(dialog().querySelector('.intro'))).toBe(
      'For Home. Measure the outer edges, in metres.',
    );
    expect(inputs().map((input) => input.value)).toEqual(['12', '8']);
    await type('12.5', '9');
    button('Save').click();
    await stable();

    expect(setSize).toHaveBeenCalledWith('garden', { width: 12.5, length: 9 });
    expect(result).toBe('saved');
  });

  it('puts each error under its field and focuses the first, saving nothing', async () => {
    await open({ width: 12, length: 8 });
    await type('9', '8m');

    button('Save').click();
    await stable();

    expect(errors()).toEqual([
      'East bed reaches 11.5 m from the left. Enter at least 11.5 m, or move it first.',
      'Enter a number in metres, like 12.5.',
    ]);
    expect(document.activeElement).toBe(inputs()[0]);
    expect(setSize).not.toHaveBeenCalled();
    expect(result).toBe('open');
  });

  it('reads a French decimal comma', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open({ width: 12.5, length: 8 });

    expect(inputs().map((input) => input.value)).toEqual(['12,5', '8']);
    await type('12,75', '8,5');
    button('Enregistrer').click();
    await stable();

    expect(setSize).toHaveBeenCalledWith('garden', { width: 12.75, length: 8.5 });
  });

  it('keeps the entries and offers Try again when the write fails', async () => {
    setSize.mockRejectedValueOnce(new Error('quota'));
    await open();
    await type('12', '8');

    button('Save').click();
    await stable();

    expect(text(dialog().querySelector('.alert'))).toBe(
      'Could not save the size. Your entries are kept.',
    );
    expect(inputs().map((input) => input.value)).toEqual(['12', '8']);
    button('Try again').click();
    await stable();
    expect(result).toBe('saved');
  });
});
