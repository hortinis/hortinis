import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { firstValueFrom } from 'rxjs';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { type Garden } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { AddSpace, type AddSpaceData } from './add-space';

describe('AddSpace', () => {
  let database: HortinisDatabase;
  let garden: Garden;
  let dialog: MatDialogRef<AddSpace, Space>;
  let closed: Promise<Space | undefined>;

  const pane = () => document.querySelector<HTMLElement>('hortinis-add-space')!;
  const input = () => pane().querySelector<HTMLInputElement>('input')!;
  const errors = () =>
    Array.from(pane().querySelectorAll('mat-error'), (error) => error.textContent?.trim());
  const alert = () => pane().querySelector('[role="alert"]')?.textContent?.trim();
  const submit = () => pane().querySelector<HTMLButtonElement>('button[type="submit"]')!;

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function type(value: string): Promise<void> {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await stable();
  }

  async function spaceNames(): Promise<string[]> {
    return (await TestBed.inject(SpacePersistence).listSpaces(garden.id)).map(({ name }) => name);
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-add-space-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    garden = await TestBed.inject(GardenService).createGarden({ name: 'Riverside allotment' });
    await TestBed.inject(SpaceService).createSpace(garden.id, { name: 'Raised bed 2' });
    dialog = TestBed.inject(MatDialog).open<AddSpace, AddSpaceData, Space>(AddSpace, {
      data: { gardenId: garden.id },
    });
    closed = firstValueFrom(dialog.afterClosed());
    await stable();
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    database.close();
    await database.delete();
  });

  it('rejects a blank name', async () => {
    await type('   ');
    submit().click();
    await stable();

    expect(errors()).toEqual(['Enter a space name.']);
    expect(document.activeElement).toBe(input());
    expect(await spaceNames()).toEqual(['Raised bed 2']);
  });

  it('rejects a name already used in the garden, ignoring case and spaces', async () => {
    await type(' raised bed 2 ');
    submit().click();
    await stable();

    expect(errors()).toEqual(['A space with this name already exists.']);
    expect(await spaceNames()).toEqual(['Raised bed 2']);
  });

  it('tells the gardener the garden is gone and offers only Close', async () => {
    await TestBed.inject(GardenService).deleteGarden(garden.id);
    await type('Cold frame');
    submit().click();
    await stable();

    expect(alert()).toBe('This garden is no longer available.');
    expect(pane().querySelector('button[type="submit"]')).toBeNull();
    const buttons = Array.from(pane().querySelectorAll('mat-dialog-actions button'));
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Close']);

    (buttons[0] as HTMLButtonElement).click();
    await expect(closed).resolves.toBeUndefined();
  });

  it('shows an alert when saving fails unexpectedly', async () => {
    vi.spyOn(TestBed.inject(SpacePersistence), 'createSpace').mockRejectedValue(
      new Error('Quota exceeded.'),
    );
    await type('Cold frame');
    submit().click();
    await stable();

    expect(alert()).toBe('Could not add the space. Try again.');
  });

  it('cannot be dismissed with Escape while saving', async () => {
    const persistence = TestBed.inject(SpacePersistence);
    const createSpace = persistence.createSpace.bind(persistence);
    let release!: () => void;
    const saving = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(persistence, 'createSpace').mockImplementation(async (...args) => {
      await saving;
      return createSpace(...args);
    });
    await type('Cold frame');
    submit().click();
    await stable();

    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    await stable();
    expect(document.querySelector('hortinis-add-space')).not.toBeNull();

    release();
    await expect(closed).resolves.toEqual(expect.objectContaining({ name: 'Cold frame' }));
    expect(await spaceNames()).toEqual(['Raised bed 2', 'Cold frame']);
  });

  it('closes with the new space', async () => {
    await type('Cold frame');
    submit().click();

    await expect(closed).resolves.toEqual({
      id: expect.any(String),
      gardenId: garden.id,
      name: 'Cold frame',
    });
  });

  it('creates one space on a double submit and shows Adding… meanwhile', async () => {
    await type('Cold frame');
    submit().click();
    submit().click();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(submit().textContent?.trim()).toBe('Adding…');
    expect(submit().disabled).toBe(true);

    await closed;
    expect(await spaceNames()).toEqual(['Raised bed 2', 'Cold frame']);
  });
});
