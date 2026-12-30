import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';
import { type SeasonRow } from '../season-draft';
import { SpaceService } from '../space/space-service';
import { type SeasonSaving } from './season-saving';
import { day, seasonPage } from '../../../../test/season-page';

describe('Season', () => {
  const season = seasonPage();
  const {
    wide,
    text,
    query,
    all,
    button,
    dialog,
    snack,
    service,
    draft,
    expectActive,
    stable,
    until,
    row,
    ready,
    render,
    type,
    click,
    toggle,
    install,
    pickDay,
    stubBack,
    amount,
    lines,
    saved,
  } = season;

  describe('the phone list', () => {
    it('starts empty and stores nothing until a crop has a name', async () => {
      await render();
      expect(text(query('.empty h2'))).toBe('What do you want to grow?');
      expectActive(query('h1'));
      expect(button('Review')).toBeUndefined();

      await click(button('Add a crop'));
      expect(text(query('h1'))).toBe('New crop');
      expectActive(query('[data-field="crop"] input'));
      await toggle('Plant');
      expect(await draft()).toBeUndefined();

      await type(query('[data-field="crop"] input'), 'Purple bean');
      await until(async () => !!(await saved()));
      expect(await saved()).toMatchObject({
        crop: { source: 'own', name: 'Purple bean' },
        start: 'planted',
      });

      await click(button('Add another'));
      expect(text(query('h1'))).toBe('New crop');
      expectActive(query('[data-field="crop"] input'));
      await click(button('Done'));
      expect(all('.row')).toHaveLength(1);
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('shows each crop with its entry, estimate, repeats and what it needs', async () => {
      await install();
      await render(
        ready('season_crop', { entry: { kind: 'harvest', kilograms: 10 } }),
        ready('season_crop', {
          entry: { kind: 'area', squareMetres: 2 },
          repeat: { count: 4, weeksApart: 3 },
        }),
        row('Bean', { start: 'planted', entry: { kind: 'count', amount: 2 } }),
      );
      await until(() => all('.summary__estimate').length === 2 && all('.tag').length === 3);

      expect(all('.row .text').map(text)).toEqual([
        'Season crop Yours to plan Sow · 15–28 March · East bed 10 kg wanted about 1.3–2 m²',
        'Season crop Yours to plan Sow · 15–28 March · East bed 4 sowings, 3 weeks apart 2 m² about 133 plants',
        'Bean own name Plant 2 plants Still needed: space, dates',
      ]);
      expect(text(query('.saved'))).toBe('Saved on this device');
    });

    it('waits for Sow or Plant without choosing one', async () => {
      await install();
      const undecided = ready('season_crop', { entry: { kind: 'count', amount: 60 } });
      delete undecided.start;
      await render(undecided);
      await until(() => !!query('.tag'));
      expect(text(query('.row .text'))).toBe(
        'Season crop Yours to plan 15–28 March · East bed 60 seeds or plants Still needed: Sow or Plant',
      );

      await click(button('Review'));
      await click(query(`[data-finish="${undecided.id}"]`));
      expectActive(query('[data-field="start"] button'));
      expect(all('[data-field="start"] [aria-checked="true"]')).toEqual([]);
      expect(await saved()).toEqual(undecided);

      await toggle('Plant');
      await until(async () => (await saved())?.start === 'planted');
      expect(await saved()).toEqual({ ...undecided, start: 'planted' });
    });

    it('waits for Sow or Plant in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      const undecided = ready('Haricot', { entry: { kind: 'count', amount: 1 } });
      delete undecided.start;
      await render(undecided);
      expect(text(query('.row .summary'))).toBe('1 graine ou plant');
      expect(text(query('.needs'))).toBe('Il manque : Semer ou Planter');
    });

    it('shows a missing Sow or Plant in the table', async () => {
      wide.set(true);
      const undecided = ready('Bean');
      delete undecided.start;
      await render(undecided);
      expect(text(query('tbody .missing'))).toBe('Sow or Plant');

      await click(query('tbody .missing'));
      expectActive(query('[data-field="start"] button'));
    });

    it.each([
      ['a default spacing for both methods', 'season_crop', 'Choose Sow or Plant first'],
      ['only a default spacing', 'planning_bean', 'Choose Sow or Plant first'],
      ['one default spacing and others', 'planning_tomato', 'Not chosen · 1 in the catalog'],
    ])('says what to do without Sow or Plant for %s', async (_, subjectId, wanted) => {
      await install({ gardenSeason: true, gardenPlanning: true });
      const undecided = ready('Crop', {
        crop: { source: 'catalog', subjectId, release: '1.0.0', names: { en: subjectId } },
        entry: { kind: 'count', amount: 60 },
      });
      delete undecided.start;
      await render(undecided);
      await click(query('.row .open'));
      await until(() => text(query('.spacing__text')) === `Spacing ${wanted}`);
      expect(lines()[1]).toContain(
        subjectId === 'planning_tomato' ? 'Choose a spacing to estimate this' : wanted,
      );
    });

    it('gives the reasons back once a letter typed in the variety is deleted', async () => {
      await install();
      const filled = ready('season_crop', { filled: { start: { factId: 'spacing' } } });
      await render(filled);
      await click(query('.row .open'));
      const variety = () => all('[data-field="crop"] input')[1];
      await until(() => !!variety());
      await type(variety(), 'T');
      await until(async () => !!(await saved())?.reasonsFor);
      await click(button('Done'));
      await click(query('.row .open'));
      await type(variety(), '');
      await until(async () => !(await saved())?.reasonsFor);
      expect(await saved()).toEqual(filled);
    });

    it.each([
      ['en', 'Choose Sow or Plant first', 'Spacing'],
      ['fr', 'Choisissez d’abord Semer ou Planter', 'Espacement'],
    ] as const)(
      'asks for Sow or Plant before a spacing, in %s',
      async (language, wanted, label) => {
        TestBed.inject(AppLanguage).select(language);
        await install();
        const undecided = ready('season_crop', { entry: { kind: 'count', amount: 60 } });
        delete undecided.start;
        await render(undecided);
        await click(query('.row .open'));
        await until(() => lines().some((line) => line.includes(wanted)));
        expect(text(query('.spacing__text'))).toBe(`${label} ${wanted}`);
      },
    );

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await install();
      await render(
        ready('season_crop', {
          entry: { kind: 'harvest', kilograms: 2.5 },
          repeat: { count: 2, weeksApart: 1 },
        }),
        row('Haricot'),
      );
      await until(() => all('.summary__estimate').length === 1 && all('.tag').length === 2);

      expect(text(query('h1'))).toBe('Brouillon de saison');
      expect(all('.row .text').map(text)).toEqual([
        'Culture de saison À vous de planifier Semer · 15–28 mars · East bed 2 semis, à 1 semaine d’intervalle Objectif : 2,5 kg environ 0,3–0,5 m²',
        'Haricot nom personnel Semer Sans quantité Il manque : espace, dates',
      ]);
    });

    it('follows a language switch in the list and the review of an existing draft', async () => {
      await install();
      await render(
        ready('season_crop', {
          entry: { kind: 'harvest', kilograms: 2.5 },
          repeat: { count: 2, weeksApart: 3 },
        }),
        row('Bean'),
      );
      await until(() => all('.summary__estimate').length === 1 && all('.tag').length === 2);
      expect(all('.row .text').map(text)[0]).toBe(
        'Season crop Yours to plan Sow · 15–28 March · East bed 2 sowings, 3 weeks apart 2.5 kg wanted about 0.3–0.5 m²',
      );
      const before = await draft();

      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(all('.row .text').map(text)[0]).toBe(
        'Culture de saison À vous de planifier Semer · 15–28 mars · East bed 2 semis, à 3 semaines d’intervalle Objectif : 2,5 kg environ 0,3–0,5 m²',
      );
      await click(button('Vérifier'));
      expect(text(query('.project__text'))).toMatch(
        /^Culture de saison À vous de planifier Semer · 15–28 mars · East bed Semis 1 sur 2 /,
      );

      TestBed.inject(AppLanguage).select('en');
      await stable();
      expect(text(query('.project__text'))).toMatch(
        /^Season crop Yours to plan Sow · 15–28 March · East bed Sowing 1 of 2 /,
      );
      expect(await draft()).toEqual(before);
    });

    it('opens a crop and returns to its row with Done and with the phone’s Back', async () => {
      const { live, back } = stubBack();
      await render(ready('Radish'), row('Leek'));
      expect(live()).toHaveLength(0);

      await click(all('.open')[0]);
      expect(text(query('h1'))).toBe('Radish');
      expectActive(query('h1'));
      await click(button('Done'));
      expectActive(all('.open')[0]);

      await click(all('.open')[1]);
      await back();
      expectActive(all('.open')[1]);

      // Review, then a crop above it: Back closes one level at a time.
      await click(button('Review'));
      await click(button('Finish: Leek'));
      expect(text(query('h1'))).toBe('Leek');
      expect(live()).toHaveLength(2);
      await back();
      expect(text(query('h1'))).toBe('Review');
      expectActive(button('Finish: Leek'));
      await back();
      expect(text(query('h1'))).toBe('Season draft');
      expect(live()).toHaveLength(0);
    });

    it('removes a crop with Undo, and moves to the next row or Add a crop', async () => {
      await render(ready('Radish'), ready('Leek'));

      await click(button('More for Radish'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);
      expectActive(query('.open'));
      expect(snack()).toContain('Radish removed.');

      await click(button('Undo', document.body));
      await until(() => all('.row').length === 2);
      expect(all('.name').map(text)[0]).toContain('Radish');
      expectActive(all('.open')[0]);
      await until(async () => (await draft())?.rows.length === 2);

      for (const name of ['Radish', 'Leek']) {
        await click(button(`More for ${name}`));
        await click(button('Remove from the draft', document.body));
        await stable();
      }
      await until(async () => (await draft()) === undefined);
      expectActive(button('Add a crop'));
      expect(text(query('.empty h2'))).toBe('What do you want to grow?');
    });

    it('puts a removed crop back without leaving the crop being added', async () => {
      await render(ready('Radish'), ready('Leek'));
      await click(button('More for Leek'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);
      await click(button('Add a crop'));
      await type(query('[data-field="crop"] input'), 'Tom');

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 3);
      expect(text(query('h1'))).toBe('Tom');
      expectActive(query('[data-field="crop"] input'));
    });

    it('puts a removed crop back after the page is left', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await render(ready('Radish'), ready('Leek'));
      await click(button('More for Leek'));
      await click(button('Remove from the draft', document.body));
      await until(async () => (await draft())?.rows.length === 1);
      season.fixture.destroy();

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 2);
      expect(errors).not.toHaveBeenCalled();
    });

    it('closes only Add a space with Back, and not while it is saving', async () => {
      const { live, back } = stubBack();
      await season.database.table('space').clear();
      await render();
      await click(button('Add a crop'));
      await click(button('Add a space', query('[data-field="space"]')!));
      await until(() => !!dialog());
      expect(live()).toHaveLength(2);

      const ref = TestBed.inject(MatDialog).openDialogs[0]!;
      ref.disableClose = true;
      await back();
      expect(dialog()).not.toBeNull();
      ref.disableClose = false;
      await back();
      expect(dialog()).toBeNull();
      expect(text(query('h1'))).toBe('New crop');
      expect(live()).toHaveLength(1);
    });

    it('says a garden has no spaces and still lists crops', async () => {
      await season.database.table('space').clear();
      await render(row('Radish'));

      expect(text(query('.no-spaces'))).toContain('This garden has no spaces yet.');
      await click(query('.open'));
      expect(query('[data-field="space"] mat-select')).toBeNull();
      expect(button('Add a space', query('[data-field="space"]')!)).toBeDefined();
    });

    it('keeps a change that could not be saved and tries again', async () => {
      await render(ready('Radish'));
      const change = vi.spyOn(service(), 'changeRow').mockRejectedValue(new Error('full'));
      await click(query('.open'));
      await toggle('Plant');
      await until(() => !!query('.alert'));

      await click(button('Done'));
      expect(text(query('.alert'))).toContain('Your last change isn’t saved.');
      expect(query('.saved')).toBeNull();
      expect(text(query('.row .line'))).toContain('Plant');
      expect((await saved())?.start).toBe('sown');

      change.mockRestore();
      await click(button('Try again'));
      await until(() => !query('.alert'));
      expect((await saved())?.start).toBe('planted');
    });
  });

  describe('one crop', () => {
    const open = async (item: SeasonRow) => {
      await render(item);
      await click(query('.open'));
    };

    it('enters seeds, an area, the whole space or a harvest, and derives the others', async () => {
      await install();
      await open(ready('season_crop'));
      await until(() => !!query('.spacing'));
      // The catalog's default for sowing is used, and never stored.
      expect(text(query('.spacing__text'))).toBe(
        'Spacing 5 cm apart, rows 30 cm The catalog’s default spacing when sown',
      );
      expect(query('.results')).toBeNull();

      await type(amount(), '60');
      await until(() => lines().length === 3);
      expect(lines()).toEqual([
        'Seeds 60 You entered',
        'Area About 0.9 m² Estimate If every seed becomes a plant East bed is 14 m²',
        expect.stringMatching(/^Harvest About 4\.5–7\.2 kg Estimate Yield from /),
      ]);
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 60 });

      await toggle('Area');
      expect(amount().value).toBe('');
      expect(query('.results')).toBeNull();
      await type(amount(), '2,5');
      expect(lines()[0]).toBe('Plants About 167 Estimate Plants left growing, not seeds to sow.');
      await click(button('Fill East bed · 14 m²'));
      expect(amount().value).toBe('14');
      expect(text(query('.whole'))).toBe('All of East bed');
      await until(async () => (await saved())?.entry?.kind === 'whole-space');
      expect(lines()[1]).toBe('Area 14 m² You entered East bed is 14 m²');

      await toggle('Harvest');
      await type(amount(), '10');
      expect(lines()).toEqual([
        'Plants About 83–133 Estimate Plants left growing, not seeds to sow.',
        expect.stringMatching(/^Area About 1\.3–2 m² Estimate Yield from .+ East bed is 14 m²$/),
        'Harvest 10 kg You entered',
      ]);
      await click(button('How this is estimated'));
      expect(all('.step').map(text)).toEqual(
        ['Area: 10 kg ÷ 5–8 kg/m² = 1.3–2 m²', 'Plants: 1.3–2 m² × 66.7 plants/m² = 83–133'].map(
          (step) => step.replace('66.7', '67'),
        ),
      );
      expect(text(query('hortinis-project-estimate'))).toContain('Curator accepted Catalog 1.0.0');

      // The seeds typed before come back while the crop is open.
      await toggle('Seeds');
      expect(amount().value).toBe('60');
      expect(await saved()).not.toHaveProperty('spacing');
    });

    it('takes a number of plants as plants, without the note on seeds', async () => {
      await install();
      await open(ready('season_crop', { start: 'planted', entry: { kind: 'count', amount: 32 } }));
      await until(() => lines().length === 3);

      expect(lines()).toEqual([
        'Plants 32 You entered',
        'Area About 2 m² Estimate East bed is 14 m²',
        expect.stringMatching(/^Harvest About 10–16 kg Estimate Yield from /),
      ]);
      await click(button('How this is estimated'));
      const how = text(query('hortinis-project-estimate'));
      expect(how).toContain('Area: 32 plants ÷ 16 plants/m² = 2 m²');
      expect(how).not.toMatch(/seed/);

      // An area gives plants too, with no note on seeds to sow.
      await toggle('Area');
      await type(amount(), '2');
      expect(lines()[0]).toBe('Plants About 32 Estimate');
    });

    it.each(['Done', 'Add another'])('saves an amount typed just before %s', async (exit) => {
      await open(ready('Bean', { start: 'planted' }));
      // Both events come before the page renders, as when a phone falls behind.
      amount().value = '12';
      amount().dispatchEvent(new Event('input', { bubbles: true }));
      button(exit)!.click();
      await stable();
      await until(async () => !!(await saved())?.entry);
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 12 });
    });

    it('keeps the last of two quick changes to what was saved', async () => {
      await open(ready('Bean', { start: 'planted', entry: { kind: 'count', amount: 1 } }));
      // Both events come before the page renders: the second goes back to the saved value.
      for (const value of ['12', '1']) {
        amount().value = value;
        amount().dispatchEvent(new Event('input', { bubbles: true }));
      }
      await stable();
      expect(amount().value).toBe('1');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 1 });
    });

    it.each<[string, () => void]>([
      ['Done', () => button('Done')!.click()],
      ['Add another', () => button('Add another')!.click()],
      ['Back: Plan', () => button('Back: Plan')!.click()],
      ['another row', () => query('.name', all('tr[data-row]')[1])!.click()],
    ])('saves an amount typed and a choice made just before %s', async (exit, leave) => {
      wide.set(exit === 'Back: Plan' || exit === 'another row');
      await render(row('Bean', { spaceId: season.bed }), row('Leek'));
      if (!wide()) {
        await click(query('.open'));
      }
      // All of it comes before the page renders.
      amount().value = '12';
      amount().dispatchEvent(new Event('input', { bubbles: true }));
      all('mat-button-toggle button')
        .find((element) => text(element) === 'Plant')!
        .click();
      leave();
      await until(async () => (await saved())?.start === 'planted');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 12 });
    });

    it('keeps the last of two quick changes, each just before another row', async () => {
      wide.set(true);
      await render(ready('Bean', { entry: { kind: 'count', amount: 1 } }), row('Leek'));
      // The first is saved, but not shown yet, when the second goes back to the earlier value.
      for (const value of ['12', '1']) {
        amount().value = value;
        amount().dispatchEvent(new Event('input', { bubbles: true }));
        query('.name', all('tr[data-row]')[1])!.click();
      }
      await stable();
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 1 });
    });

    it('keeps a choice made just as another crop’s save is read back', async () => {
      await render(row('Bean'), row('Leek'));
      await click(all('.open')[1]);
      all('mat-button-toggle button')
        .find((element) => text(element) === 'Plant')!
        .click();
      // The live read gives new copies of every row, this one unchanged.
      const read = (season.fixture.componentInstance as unknown as { saving: SeasonSaving }).saving
        .draft;
      read.set(structuredClone(read.value()));
      await until(async () => (await saved(1))?.start === 'planted');
    });

    it('refuses a bad number, hides its results and saves the rest', async () => {
      await install();
      await open(ready('season_crop', { entry: { kind: 'count', amount: 60 } }));
      await until(() => lines().length === 3);

      await type(amount(), '6.5');
      amount().dispatchEvent(new FocusEvent('blur'));
      await stable();
      expect(text(query('hortinis-season-amount mat-error'))).toBe(
        'Enter a whole number from 1 to 100,000, like 60.',
      );
      expect(lines()).toEqual([]);
      await toggle('Plant');
      await until(async () => (await saved())?.start === 'planted');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 60 });
      expect(amount().value).toBe('6.5');
    });

    it('says a window is reversed or incomplete, whichever date was changed', async () => {
      const window = { start: day('2027-05-10'), end: day('2027-05-20') };
      await open(ready('Radish', { dates: window }));
      const errors = () => all('[data-field="dates"] mat-error').map(text);
      expect(errors()).toEqual([]);

      await pickDay('start', 25);
      expect(errors()).toEqual(['The end must be on or after the start.']);
      expect((await saved())?.dates).toEqual(window);
      await pickDay('start', 12);
      expect(errors()).toEqual([]);
      await until(async () => {
        const dates = (await saved())?.dates;
        return dates !== 'no-date' && dates?.start === '2027-05-12';
      });
    });

    it.each([
      ['start', 'Enter an end, or tick No date yet.'],
      ['end', 'Enter a start, or tick No date yet.'],
    ] as const)('asks for the other date after only a %s', async (field, message) => {
      await open(row('Radish'));
      const errors = () => all('[data-field="dates"] mat-error').map(text);
      expect(errors()).toEqual([]);
      await pickDay(field, 25);
      expect(errors()).toEqual([message]);
      await click(query('mat-checkbox input'));
      expect(errors()).toEqual([]);
    });

    it('goes back to the crop and variety before the edit when the name is erased', async () => {
      await install();
      const item = ready('season_crop', {
        variety: {
          source: 'catalog',
          subjectId: 'season_cultivar',
          release: '1.0.0',
          names: { en: 'Season cultivar', fr: 'Season cultivar' },
        },
      });
      await open(item);
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      for (const name of ['Season cro', 'S', '']) {
        await type(crop(), name);
      }
      await click(button('Done'));
      expect(text(query('.name'))).toContain('Season crop · Season cultivar');
      await until(async () => (await saved())?.crop.source === 'catalog');
      expect(await saved()).toEqual(item);
    });

    it('leaves nothing of a new crop whose name is erased', async () => {
      await render();
      await click(button('Add a crop'));
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      for (const name of ['T', 'Tom', 'T', '']) {
        await type(crop(), name);
      }
      await until(async () => !(await draft()));
      expectActive(crop());
      await type(crop(), 'Leek');
      await until(async () => !!(await saved()));

      await type(crop(), '');
      await click(button('Done'));
      await until(async () => !(await draft()));
      expect(all('.row')).toHaveLength(0);
      expect(snack()).not.toContain('no longer in the draft');
    });

    it('never goes back to a half-typed name', async () => {
      await install();
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      const again = async () => {
        crop().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        await stable();
      };
      const item = ready('season_crop');
      await open(item);
      await type(crop(), 'S');
      await again();
      await type(crop(), '');
      await until(async () => (await saved())?.crop.source === 'catalog');
      expect(await saved()).toEqual(item);

      await click(button('Add another'));
      await type(crop(), 'T');
      await again();
      await type(crop(), '');
      await until(async () => (await draft())?.rows.length === 1);
      expect(text(query('h1'))).toBe('New crop');
    });

    it.each<[string, Partial<SeasonRow>, string[]]>([
      [
        'chamber_crop',
        { entry: { kind: 'count', amount: 6 } },
        [
          'Seeds 6 You entered',
          'Area Choose a spacing to estimate this East bed is 14 m²',
          'Harvest The catalog’s harvest figure comes from a growth chamber or soilless culture, so it isn’t used.',
        ],
      ],
      [
        'twin_crop',
        { entry: { kind: 'harvest', kilograms: 5 } },
        [
          'Plants Not estimated',
          'Area The catalog has several yields for Twin crop, so none is used. East bed is 14 m²',
          'Harvest 5 kg You entered Your harvest is kept as a goal.',
        ],
      ],
      [
        'silent_season_crop',
        { entry: { kind: 'area', squareMetres: 2 } },
        [
          'Plants No spacing in the catalog for Silent season crop',
          'Area 2 m² You entered East bed is 14 m²',
          'Harvest No yield in the catalog for Silent season crop',
        ],
      ],
      [
        'gone_crop',
        { entry: { kind: 'area', squareMetres: 2 } },
        [
          'Plants No spacing in the catalog for Gone crop',
          'Area 2 m² You entered East bed is 14 m²',
          'Harvest No yield in the catalog for Gone crop',
        ],
      ],
    ])('says why %s has no figure', async (name, fields, expected) => {
      await install();
      await open(ready(name, fields));
      await until(() => lines().length === 3);
      expect(lines()).toEqual(expected);
    });

    it('needs the size of a whole space taken off the plan', async () => {
      await install();
      await render(ready('season_crop', { entry: { kind: 'whole-space' } }));
      await until(() => text(query('.summary')).includes('14 m²'));
      await TestBed.inject(SpaceService).removeFromPlan(season.gardenId, season.bed);
      await until(() => !!query('.needs'));

      expect(text(query('.needs'))).toBe('Still needed: the space’s size on the plan');
      expect(text(query('.summary'))).toBe('Whole space');
      await click(query('.open'));
      expect(lines()[1]).toContain('East bed isn’t on the plan, so its size isn’t known.');
      expect(query('hortinis-project-estimate')).toBeNull();
    });

    it('keeps one number for an own crop and without a catalog', async () => {
      await open(ready('Bean', { entry: { kind: 'harvest', kilograms: 5 } }));
      expect(query('.kinds')).toBeNull();
      expect(text(query('.info'))).toContain('“Bean” is your own name');
      expect(text(query('hortinis-season-amount mat-hint'))).toBe(
        'Goal: 5 kg. A number here replaces it.',
      );
      await type(amount(), '40');
      await until(async () => (await saved())?.entry?.kind === 'count');
      season.fixture.destroy();

      await service().discard(season.gardenId);
      await open(ready('season_crop'));
      await until(() => !!query('.info'));
      expect(text(query('.info'))).toContain('No plant catalog is installed');
    });

    it('chooses a spacing, types an own one and goes back to the default', async () => {
      await install();
      await open(ready('season_crop', { entry: { kind: 'count', amount: 60 } }));
      await until(() => !!query('.spacing'));
      const openDialog = async () => {
        query('#season-spacing-button')!.focus();
        await click(query('#season-spacing-button'));
        await until(() => !!dialog()?.querySelector('input[type="radio"]'));
      };
      const radios = () => all('input[type="radio"]', dialog()!) as HTMLInputElement[];
      const choose = async (index: number) => {
        await click(radios()[index]);
        await click(button('Use this spacing', dialog()!));
        await until(() => !dialog());
      };

      await openDialog();
      expect(text(query('h2', dialog()!))).toBe('Spacing for Season crop');
      expect(radios().findIndex(({ checked }) => checked)).toBe(0);
      const cards = all('.card', dialog()!).map(text);
      expect(cards[0]).toMatch(
        /^5 cm apart, rows 30 cm Catalog default 67 plants per m² For 60 seeds: about 0.9 m²/,
      );
      expect(cards.some((card) => card.startsWith('5–7.5 cm apart, rows 15–30 cm'))).toBe(true);
      expect(cards.some((card) => card.includes('Greenhouse'))).toBe(true);
      expect(cards.at(-1)).toBe('My own spacing');

      await choose(1);
      await until(async () => (await saved())?.spacing?.source === 'catalog');
      expectActive(query('#season-spacing-button'));
      expect(query('.spacing__text')?.textContent).not.toContain('default');

      await openDialog();
      expect(radios().findIndex(({ checked }) => checked)).toBe(1);
      await click(radios().at(-1));
      await click(button('Use this spacing', dialog()!));
      const own = all('.own input', dialog()!);
      expectActive(own[0]);
      await type(own[0], '4');
      await type(own[1], '20');
      expect(text(all('.card', dialog()!).at(-1))).toContain('125 plants per m²');
      await click(button('Use this spacing', dialog()!));
      await until(async () => (await saved())?.spacing?.source === 'own');
      expect(text(query('.spacing__text'))).toBe('Spacing 4 cm apart, rows 20 cm Your own spacing');

      await openDialog();
      await choose(0);
      await until(async () => !(await saved())?.spacing);
      expect(text(query('.spacing__text'))).toContain('The catalog’s default spacing when sown');
    });

    it('compares spacings in a table and has none chosen without a default', async () => {
      wide.set(true);
      await install();
      await render(ready('twin_crop', { entry: { kind: 'count', amount: 6 } }));
      await until(() => !!query('.spacing'));
      expect(text(query('.spacing__text'))).toBe('Spacing Not chosen · 1 in the catalog');

      await click(query('#season-spacing-button'));
      await until(() => !!dialog()?.querySelector('table'));
      expect(text(query('.intro', dialog()!))).toContain('The catalog has no default');
      expect(all('th', dialog()!).map(text)).toEqual([
        'Spacing',
        'Per m²',
        'For 6 seeds',
        'Applies to',
        'Source',
      ]);
      expect(button('Use this spacing', dialog()!)!.disabled).toBe(true);
      await click(query('tr.option', dialog()!));
      await click(button('Use this spacing', dialog()!));
      await until(async () => (await saved())?.spacing?.source === 'catalog');
    });

    it('uses a catalog window, then repeats it with the total written out', async () => {
      await install();
      await open(row('season_crop', { spaceId: season.bed, entry: { kind: 'count', amount: 60 } }));
      await until(() => !!query('hortinis-catalog-windows .toggle'));
      const repeat = () => query<HTMLButtonElement>('mat-slide-toggle button')!;
      expect(repeat().disabled).toBe(true);
      expect(text(query('#season-repeat-text'))).toBe('Enter dates first to repeat it.');

      await click(query('hortinis-catalog-windows .toggle'));
      await click(query('.window__use'));
      await until(async () => !!(await saved())?.dates);
      expect((await saved())?.dates).toEqual({ start: '2027-03-15', end: '2027-05-16' });
      expect(text(query('.window__use'))).toContain('Used: 15 Mar – 16 May 2027');
      expect(text(query('[data-field="dates"] .note'))).toMatch(/^From the catalog window for /);

      await click(repeat());
      await until(() => all('.repeats li').length === 2);
      expect(text(query('#season-amount-heading'))).toBe('How much for each sowing? (optional)');
      expect(text(query('hortinis-season-amount .note'))).toBe('2 × 60 seeds = 120 in total');
      expect(all('.repeats li').map(text)).toEqual([
        'Sowing 1 of 2 15 March – 16 May',
        'Sowing 2 of 2 29 March – 30 May',
      ]);

      await click(query('mat-checkbox input'));
      await until(async () => (await saved())?.dates === 'no-date');
      expect(await saved()).not.toHaveProperty('repeat');
      expect(repeat().disabled).toBe(true);
    });

    it('reads the amount in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await install();
      await open(ready('season_crop'));
      await until(() => !!query('.spacing'));
      await toggle('Récolte');
      await type(amount(), '2,5');

      expect(text(query('#season-amount-heading'))).toBe('Quelle quantité ? (facultatif)');
      expect(lines()).toEqual([
        'Plants Environ 21–33 Estimation Plants laissés en place, pas graines à semer.',
        expect.stringMatching(
          /^Surface Environ 0,3–0,5 m² Estimation Rendement : .+ East bed : 14 m²$/,
        ),
        'Récolte 2,5 kg Votre saisie',
      ]);
    });

    it('follows a change of another tab and closes when the crop leaves the draft', async () => {
      const item = ready('Radish');
      await open(item);
      await service().changeRow(season.gardenId, { ...item, start: 'planted' });
      await until(() => !!all('mat-button-toggle-group.start .mat-button-toggle-checked').length);
      await until(() =>
        text(query('mat-button-toggle-group.start .mat-button-toggle-checked')).includes('Plant'),
      );

      await service().removeRow(season.gardenId, item.id);
      await until(() => text(query('h1')) === 'Season draft');
      expect(snack()).toContain('This crop is no longer in the draft.');
    });
  });
});
