import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { GardenPersistence } from '../../../persistence/features/garden-persistence';
import { HortinisDatabase } from '../../../persistence/hortinis-database';
import { CreateGarden, type CreateGardenResult } from './create-garden';

describe('CreateGarden', () => {
  let database: HortinisDatabase;
  let closed: Promise<CreateGardenResult | undefined>;

  const pane = () => document.querySelector<HTMLElement>('hortinis-create-garden');
  const buttons = () =>
    Array.from(pane()!.querySelectorAll<HTMLButtonElement>('mat-dialog-actions button'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function submit(name: string): Promise<void> {
    const input = pane()!.querySelector('input')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await stable();
    pane()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await stable();
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-create-garden-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    const dialog = TestBed.inject(MatDialog).open<CreateGarden, undefined, CreateGardenResult>(
      CreateGarden,
    );
    closed = firstValueFrom(dialog.afterClosed());
    await stable();
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    database.close();
    await database.delete();
  });

  it('cannot be closed and disables both buttons while saving', async () => {
    const persistence = TestBed.inject(GardenPersistence);
    const createGarden = persistence.createGarden.bind(persistence);
    let release!: () => void;
    const saving = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(persistence, 'createGarden').mockImplementation(async (input) => {
      await saving;
      return createGarden(input);
    });
    await submit('Orchard');

    expect(buttons().map((button) => [button.textContent?.trim(), button.disabled])).toEqual([
      ['Cancel', true],
      ['Create', true],
    ]);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')?.click();
    await stable();
    expect(pane()).not.toBeNull();

    release();
    await expect(closed).resolves.toEqual({
      type: 'success',
      garden: expect.objectContaining({ name: 'Orchard' }),
    });
  });

  it('closes with the new garden', async () => {
    await submit(' Orchard ');

    await expect(closed).resolves.toEqual({
      type: 'success',
      garden: expect.objectContaining({ id: expect.any(String), name: 'Orchard' }),
    });
    expect(
      (await TestBed.inject(GardenPersistence).listEnabledGardens()).map(({ name }) => name),
    ).toEqual(['Orchard']);
  });
});
