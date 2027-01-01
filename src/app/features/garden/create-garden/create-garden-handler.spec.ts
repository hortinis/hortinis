import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { StorageProtection } from '../../app-shell/storage-protection';
import { type Garden } from '../../garden';
import { CurrentGarden } from '../current-garden';
import { GardenService } from '../garden-service';
import { CreateGardenHandler } from './create-garden-handler';

// Loaded on demand. Loading it here keeps that time out of the first test.
import './create-garden';

describe('CreateGardenHandler', () => {
  const list = signal<Garden[]>([]);
  const protect = vi.fn(async () => undefined);
  const garden = { name: 'Home' } as Garden;
  const pane = () => document.querySelector('hortinis-create-garden');

  async function open(): Promise<{ created: Promise<Garden | undefined> }> {
    const created = TestBed.inject(CreateGardenHandler).createGarden();
    await vi.waitFor(() => expect(pane()).not.toBeNull());
    await TestBed.inject(ApplicationRef).whenStable();
    return { created };
  }

  async function create(): Promise<Garden | undefined> {
    const { created } = await open();
    pane()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(pane()).toBeNull());
    return created;
  }

  function configure(asksGardener: boolean): void {
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: CurrentGarden, useValue: { list } },
        { provide: GardenService, useValue: { createGarden: async () => garden } },
        { provide: StorageProtection, useValue: { asksGardener, protect } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  }

  beforeEach(() => {
    list.set([]);
    protect.mockClear();
  });

  afterEach(() => TestBed.inject(MatDialog).closeAll());

  it('asks to protect storage after the first garden only', async () => {
    configure(false);
    expect(await create()).toBe(garden);
    expect(protect).toHaveBeenCalledOnce();

    list.set([garden]);
    await create();
    expect(protect).toHaveBeenCalledOnce();
  });

  it('does not ask after a cancelled dialog', async () => {
    configure(false);
    const { created } = await open();
    TestBed.inject(MatDialog).closeAll();
    expect(await created).toBeUndefined();
    expect(protect).not.toHaveBeenCalled();
  });

  it('announces the question of Firefox for the first garden only', async () => {
    configure(true);
    await open();
    expect(pane()?.textContent).toContain('Firefox may then ask to store data.');
    TestBed.inject(MatDialog).closeAll();
    await vi.waitFor(() => expect(pane()).toBeNull());

    list.set([garden]);
    await open();
    expect(pane()?.textContent).not.toContain('Firefox');
  });
});
