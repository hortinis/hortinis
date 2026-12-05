import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { HortinisDatabase } from '../persistence/hortinis-database';
import { destinations } from './routing';

describe('routing', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-routing-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('lists Garden walk, Gardens and the internal catalog preview', () => {
    expect(destinations.map(({ path, label }) => [path, label])).toEqual([
      ['/walk', 'gardenWalk'],
      ['/gardens', 'gardens'],
      ['/catalog-preview', 'catalogPreview'],
    ]);
  });

  it.each(['/', '/home', '/schedule', '/no/such/page'])('sends %s to the walk', async (url) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);

    expect(TestBed.inject(Router).url).toBe('/walk');
  });
});
