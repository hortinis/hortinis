import 'fake-indexeddb/auto';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { Garden } from './garden';
import { GardenService } from './garden-service';
import { generateUuidV7 } from '../../utils/uuid-v7';

describe('Garden', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<Garden>;
  let gardens: GardenService;

  const names = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('li > span'),
      (item) => item.textContent,
    );

  async function rendered(expected: string[]): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt++) {
      await fixture.whenStable();
      if (JSON.stringify(names()) === JSON.stringify(expected)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(names()).toEqual(expected);
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-garden-page-${crypto.randomUUID()}`);
    await TestBed.configureTestingModule({
      imports: [Garden, MatIconTestingModule],
      providers: [{ provide: HortinisDatabase, useValue: database }],
    }).compileComponents();
    gardens = TestBed.inject(GardenService);
    fixture = TestBed.createComponent(Garden);
  });

  afterEach(async () => {
    fixture.destroy();
    database.close();
    await database.delete();
  });

  it('shows gardens created elsewhere without reloading', async () => {
    await rendered([]);
    await gardens.createGarden({ name: 'Kitchen garden' });
    await rendered(['Kitchen garden']);
  });

  it('removes a deleted garden from the list', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    await gardens.createGarden({ name: 'Orchard' });
    await rendered(['Kitchen garden', 'Orchard']);

    await expect(gardens.deleteGarden(kitchen.id)).resolves.toEqual({ ok: true });
    await rendered(['Orchard']);
  });

  it('offers "Create a garden" under a focusable page heading', async () => {
    await rendered([]);
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toBe('Gardens');
    expect(element.querySelector('h1')?.tabIndex).toBe(-1);
    expect(element.querySelector('button[matButton]')?.textContent?.trim()).toBe('Create a garden');
  });

  it('reports a missing garden as an expected failure', async () => {
    await expect(gardens.deleteGarden(generateUuidV7())).resolves.toEqual({
      ok: false,
      failure: 'not-found',
    });
  });
});
