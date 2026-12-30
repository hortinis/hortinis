import 'fake-indexeddb/auto';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppLanguage } from '../../localization/app-language';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { GardenService } from '../garden/garden-service';
import { type SeasonRow } from '../season-draft';
import { SeasonFollowUp } from './season-follow-up';
import { dates, seasonPage } from '../../../../test/season-page';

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
    projects,
    active,
    expectActive,
    url,
    stable,
    until,
    row,
    ready,
    createPage,
    render,
    type,
    click,
    press,
    install,
    stubBack,
    amount,
    saved,
  } = season;

  describe('the desktop table', () => {
    beforeEach(() => wide.set(true));
    const rows = () => all('tr[data-row]');
    const name = (index: number) => query('.name', rows()[index])!;

    it('types several crops in a row, from the catalog or an own name', async () => {
      await install();
      await render();
      const line = () => query<HTMLInputElement>('#season-add')!;
      expectActive(line());
      await until(async () => {
        await type(line(), 'season');
        return document.querySelectorAll('mat-option').length === 3;
      });

      await type(line(), 'season CROP');
      await press(line(), 'Enter');
      await type(line(), 'Purple bean');
      await press(line(), 'Enter');

      expectActive(line());
      expect(line().value).toBe('');
      await until(() => text(query('th .sub', rows()[0])) === 'Yours to plan');
      expect(rows().map((element) => text(query('th', element)))).toEqual([
        'Season crop Yours to plan',
        'Purple bean own name',
      ]);
      expect(rows()[1]!.classList).toContain('selected');
      expect(text(query('#season-crop-name'))).toBe('Purple bean');
      await until(async () => (await draft())?.rows.length === 2);
      expect((await saved())?.crop).toMatchObject({ subjectId: 'season_crop' });
      await press(line(), 'Enter');
      expect(rows()).toHaveLength(2);
    });

    it('adds and shows a suggestion once, chosen with the mouse or the keyboard', async () => {
      await install();
      await render(ready('Radish'));
      const line = () => query<HTMLInputElement>('#season-add')!;
      const option = () =>
        Array.from(document.querySelectorAll<HTMLElement>('mat-option')).find(
          (element) => text(element) === 'Season crop',
        );
      const suggest = async () => {
        line().focus();
        await until(async () => {
          await type(line(), 'Season cro');
          return !!option();
        });
      };
      await click(name(0));
      await suggest();
      // Pressing an option can take focus from the line first.
      line().blur();
      await click(option());
      await until(() => rows().length === 2);
      expect(text(query('#season-crop-name'))).toBe('Season crop');
      expect(line().value).toBe('');
      expectActive(line());

      await click(name(0));
      await suggest();
      await press(line(), 'ArrowDown');
      await press(line(), 'Enter');
      await until(() => rows().length === 3);
      expect(line().value).toBe('');
      expectActive(line());
      await until(async () => (await draft())?.rows.length === 3);
      expect((await draft())!.rows.slice(1).map(({ crop }) => crop)).toEqual([
        expect.objectContaining({ subjectId: 'season_crop' }),
        expect.objectContaining({ subjectId: 'season_crop' }),
      ]);
    });

    describe('while the catalog loads', () => {
      const line = () => query<HTMLInputElement>('#season-add')!;
      let finish: () => void;
      /** The page is not stable while the catalog is read: wait without `stable` until then. */
      const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

      /** Opens the draft and holds the read of the catalog until `finish` is called. */
      async function openEarly(fails: boolean, ...items: SeasonRow[]): Promise<void> {
        await install();
        for (const item of items) {
          await service().addRow(season.gardenId, item);
        }
        const persistence = TestBed.inject(CatalogPersistence);
        const browse = persistence.browse.bind(persistence);
        const held = new Promise<void>((resolve) => (finish = resolve));
        vi.spyOn(persistence, 'browse').mockImplementation(async () => {
          await held;
          if (fails) throw new Error('unreadable');
          return browse();
        });
        createPage();
        await vi.waitFor(() => expect(rows()).toHaveLength(items.length));
        await vi.waitFor(() => expect(line()).not.toBeNull());
      }

      async function change(value: string): Promise<void> {
        line().value = value;
        line().dispatchEvent(new Event('input'));
        await pause();
      }

      async function enter(name: string): Promise<void> {
        line().focus();
        await change(name);
        line().dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            keyCode: 13,
            bubbles: true,
            cancelable: true,
          }),
        );
        await pause();
        expect(line().value).toBe('');
      }

      const names = async () =>
        ((await draft())?.rows ?? []).map(({ crop }) =>
          crop.source === 'own' ? crop.name : crop.subjectId,
        );

      it('adds each crop entered, in order, and only those', async () => {
        await openEarly(false);
        await enter('Radish');
        await enter('Season crop');
        // Typed on, without Enter.
        await change('Radish');
        expect(rows()).toHaveLength(0);

        finish();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'season_crop']);
        expect(rows().map((element) => text(query('.name', element)))).toEqual([
          'Radish',
          'Season crop',
        ]);
        expect(line().value).toBe('Radish');
        expectActive(line());
        expect(text(query('#season-crop-name'))).toBe('Season crop');
      });

      it('adds them once the catalog is read, before a later one, while facts load', async () => {
        let release: () => void = () => undefined;
        const facts = new Promise<void>((resolve) => (release = resolve));
        const persistence = TestBed.inject(CatalogPersistence);
        const withSnapshot = persistence.withSnapshot.bind(persistence);
        vi.spyOn(persistence, 'withSnapshot').mockImplementation(async (...read) => {
          await facts;
          return withSnapshot(...read);
        });
        await openEarly(false, ready('season_crop'));
        await enter('Twin crop');
        finish();
        const { catalog } = season.fixture.componentInstance as unknown as {
          catalog: () => unknown;
        };
        await vi.waitFor(() => expect(catalog()).toBeDefined());
        await enter('Chamber crop');

        await vi.waitFor(() => expect(rows()).toHaveLength(3));
        expect(text(query('#season-crop-name'))).toBe('Chamber crop');
        release();
        await until(async () => (await names()).length === 3);
        expect(await names()).toEqual(['season_crop', 'twin_crop', 'chamber_crop']);
        expect(text(query('#season-crop-name'))).toBe('Chamber crop');
      });

      /** Taps Create in the review while a crop entered waits for the catalog. */
      async function createEarly(...others: SeasonRow[]): Promise<void> {
        await openEarly(false, ready('Radish'), ...others);
        await enter('Season crop');
        button('Review and create')!.click();
        await pause();
        query('.create')!.click();
        await pause();
      }

      it('creates once the crops entered are added, and keeps them in the draft', async () => {
        await createEarly();
        expect(await projects()).toHaveLength(0);

        finish();
        await until(() => url() === `/plan/${season.gardenId}`);
        expect(await projects()).toHaveLength(1);
        expect(await names()).toEqual(['season_crop']);
        expect(snack()).toContain('1 crop stays in the draft.');
      });

      it('creates nothing when the gardener goes back before, and stays there', async () => {
        const leek = row('Leek');
        await createEarly(leek);
        button('Back: Season draft')!.click();
        await pause();
        await service().changeRow(season.gardenId, { ...leek, spaceId: season.bed, dates });
        finish();
        await until(async () => (await names()).length === 3);
        expect(await projects()).toHaveLength(0);
        expect(text(query('h1'))).toBe('Season draft');
        expect(url()).toBe('/');
        expect(button('Review and create')!.disabled).toBe(false);
      });

      it('creates once when Create is tapped again after going back', async () => {
        await createEarly();
        const written = vi.spyOn(service(), 'create');
        button('Back: Season draft')!.click();
        await pause();
        button('Review and create')!.click();
        await pause();
        expect(text(query('.create'))).toBe('Create 1 crop project');
        query('.create')!.click();
        await pause();
        finish();
        await until(() => url() === `/plan/${season.gardenId}`);
        expect(written).toHaveBeenCalledTimes(1);
        expect(await projects()).toHaveLength(1);
        expect(await names()).toEqual(['season_crop']);
      });

      it.each<[string, (bean: SeasonRow) => Promise<unknown>]>([
        ['changed', (bean) => service().changeRow(season.gardenId, { ...bean, start: 'planted' })],
        [
          'made incomplete',
          ({ id, crop, start }) => service().changeRow(season.gardenId, { id, crop, start }),
        ],
        ['removed', ({ id }) => service().removeRow(season.gardenId, id)],
      ])('creates nothing when a crop to create is %s elsewhere before', async (_, change) => {
        const bean = ready('Bean');
        await createEarly(bean);
        await change(bean);
        await pause();
        finish();
        await until(() => !!query('.foot [role="alert"]'));
        expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
        expect(await projects()).toHaveLength(0);
        expect(text(query('h1'))).toBe('Review');
      });

      it('says so when every crop to create is made incomplete elsewhere before', async () => {
        await createEarly();
        const { id, crop, start } = (await saved())!;
        await service().changeRow(season.gardenId, { id, crop, start });
        await pause();
        finish();
        await until(() => !!query('.foot [role="alert"]'));
        expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
        expect(await projects()).toHaveLength(0);
      });

      it('says nothing was created when the page is left before', async () => {
        await createEarly();
        season.fixture.destroy();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'Season crop']);
        expect(await projects()).toHaveLength(0);
        expect(snack()).toContain('Could not create the crop projects.');
        finish();
      });

      it('leaves the review when another tab empties the draft before', async () => {
        await createEarly();
        await service().discard(season.gardenId);
        await pause();
        finish();
        await until(() => url() === `/plan/${season.gardenId}`);
        expect(await projects()).toHaveLength(0);
        expect(snack()).toContain(TestBed.inject(AppLanguage).text('cropsGoneElsewhere'));
      });

      it('takes an own name when the catalog cannot be read', async () => {
        await openEarly(true);
        await enter('Season crop');
        finish();
        await until(async () => (await names()).length === 1);
        expect(await names()).toEqual(['Season crop']);
      });

      it('leaves the crop being edited, its focus and what is typed alone', async () => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        amount().focus();
        amount().value = '6.5';
        amount().dispatchEvent(new Event('input'));
        await pause();

        finish();
        await until(async () => (await names()).length === 2);
        expect(text(query('#season-crop-name'))).toBe('Radish');
        expectActive(amount());
        expect(amount().value).toBe('6.5');
      });

      it.each([
        ['the review is open', () => button('Review and create')!.click()],
        ['the screen is narrower', () => wide.set(false)],
      ])('adds the crop also when %s by then', async (_, change) => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        change();
        await pause();
        expect(line()).toBeNull();
        const heading = text(query('h1'));

        finish();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'season_crop']);
        expect(text(query('h1'))).toBe(heading);
      });

      it('keeps the name when the page is left first', async () => {
        await openEarly(false);
        await enter('Season crop');
        season.fixture.destroy();
        await until(async () => (await names()).length === 1);
        expect(await names()).toEqual(['Season crop']);
        finish();
      });

      it.each(['before', 'after'])(
        'still adds the crop when the discard fails %s the catalog is read',
        async (when) => {
          await openEarly(false, ready('Radish'));
          await enter('Season crop');
          let fail: () => void = () => undefined;
          vi.spyOn(service(), 'discard').mockReturnValueOnce(
            new Promise((_, reject) => (fail = () => reject(new Error('full')))),
          );
          button('Discard draft')!.click();
          await vi.waitFor(() => expect(button('Discard draft', dialog()!)).toBeDefined());
          button('Discard draft', dialog()!)!.click();
          await vi.waitFor(() => expect(service().discard).toHaveBeenCalled());
          for (const step of when === 'before' ? [fail, finish] : [finish, fail]) {
            step();
            await pause();
          }
          await until(async () => (await names()).length === 2);
          expect(await names()).toEqual(['Radish', 'season_crop']);
          expect(snack()).toContain('Could not discard the draft.');
        },
      );

      it('adds nothing to a draft discarded meanwhile', async () => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        button('Discard draft')!.click();
        await vi.waitFor(() => expect(button('Discard draft', dialog()!)).toBeDefined());
        button('Discard draft', dialog()!)!.click();
        await vi.waitFor(async () => expect(await draft()).toBeUndefined());
        finish();
        await stable();
        expect(await draft()).toBeUndefined();
      });
    });

    it('moves between crops, edits with Enter or a click and returns with Escape', async () => {
      await install();
      await render(
        ready('season_crop', { entry: { kind: 'harvest', kilograms: 10 } }),
        row('Leek', { spaceId: season.bed }),
        row('Bean'),
      );
      await until(() => !!query('td .estimated'));
      expectActive(query('h1'));
      expect(all('td', rows()[0]).map(text).slice(0, 5)).toEqual([
        'East bed 14 m²',
        '15–28 March Sow',
        'Estimate: 83–133 ≈ 83–133 plants',
        'Estimate: 1.3–2 m² ≈ 1.3–2 m²',
        'You entered: 10 kg 10 kg',
      ]);
      // Before a run, what is missing is only something left to do.
      expect(all('.missing mat-icon')).toHaveLength(0);

      name(0).focus();
      await press(name(0), 'ArrowDown');
      expectActive(name(1));
      expect(name(1).getAttribute('aria-current')).toBe('true');
      await press(name(1), 'ArrowUp');
      await press(name(0), 'ArrowUp');
      expectActive(name(0));

      // Enter on a button is a click: the first missing field takes focus.
      await click(name(1));
      expect(text(query('#season-crop-name'))).toBe('Leek');
      expectActive(query('.window-start input'));
      await press(active()!, 'Escape');
      expectActive(name(1));

      await click(all('td', rows()[0])[4]);
      expectActive(amount());
      expect(text(query('#season-crop-name'))).toBe('Season crop');
      await click(all('td', rows()[2])[0]);
      expectActive(query('[data-field="space"] mat-select'));
    });

    it('puts a removed crop back without leaving the fields or the line in use', async () => {
      await render(ready('Radish'), ready('Leek'), ready('Bean'));
      const undo = async () => {
        const action = button('Undo', document.body)!;
        action.focus();
        await click(action);
      };
      const remove = async (crop: string) => {
        await click(button(`More for ${crop}`, query('table')!));
        await click(button('Remove from the draft', document.body));
        await until(() => rows().length === 2);
      };

      // Straight into the panel, which always shows a crop here.
      await remove('Leek');
      expect(text(query('#season-crop-name'))).toBe('Bean');
      amount().focus();
      await type(amount(), '6.5');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Bean');
      expect(amount().value).toBe('6.5');

      await remove('Leek');
      const line = query<HTMLInputElement>('#season-add')!;
      line.focus();
      await type(line, 'Tom');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Bean');
      expect(line.value).toBe('Tom');

      // Nothing in use: the crop is shown again.
      await remove('Leek');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Leek');
      expectActive(name(1));
    });

    it('keeps the open crop and what is typed when crossing 760 px', async () => {
      await install();
      await render(ready('season_crop'), ready('Leek'));
      await until(() => !!query('.spacing'));
      await click(all('td', rows()[0])[2]);
      await type(amount(), '6.5');

      wide.set(false);
      await stable();
      expect(text(query('h1'))).toBe('Season crop');
      expect(amount().value).toBe('6.5');
      expect(query('hortinis-season-table')).toBeNull();

      wide.set(true);
      await stable();
      expect(amount().value).toBe('6.5');
      expect(rows()).toHaveLength(2);
    });
  });

  describe('review and create', () => {
    const create = () => query<HTMLButtonElement>('.create')!;

    it('creates the ready crops once on a double tap and keeps the others', async () => {
      const repeated = ready('Radish', {
        entry: { kind: 'count', amount: 60 },
        repeat: { count: 2, weeksApart: 3 },
      });
      await render(repeated, row('Leek'), ready('Bean', { dates: 'no-date' }));
      await click(button('Review'));

      expectActive(query('h1'));
      expect(text(query('.sum'))).toBe('3 crop projects ready · 1 crop to finish');
      expect(text(query('.unfinished'))).toContain('1 crop needs something first');
      expect(text(query('.unfinished'))).toContain('Leek Still needed: space, dates');
      expect(all('.month-heading').map(text)).toEqual([
        'March 2027 1',
        'April 2027 1',
        'No date yet 1',
      ]);
      expect(all('.project__text').map(text)).toEqual([
        'Radish Sow · 15–28 March · East bed Sowing 1 of 2 60 seeds',
        'Radish Sow · 5–18 April · East bed Sowing 2 of 2 60 seeds',
        'Bean Sow · No date yet · East bed No amount',
      ]);

      expect(text(create())).toBe('Create the 3 ready');
      create().click();
      create().click();
      await stable();
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(await projects()).toHaveLength(3);
      expect((await draft())?.rows).toHaveLength(1);
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('draft');
      expect(snack()).toContain('3 crop projects created. 1 crop stays in the draft.');

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 3);
      expect(await projects()).toHaveLength(0);
      expect(snack()).toContain('3 crop projects removed. Their crops are back in the draft.');
    });

    it('creates them all on desktop, with the calendar', async () => {
      wide.set(true);
      await render(ready('Radish'), ready('Leek', { start: 'planted' }));
      await click(button('Review and create'));

      expect(text(query('.sum'))).toBe('2 crop projects from 2 crops');
      expect(all('.calendar__months span').map(text)).toEqual(['Mar']);
      expect(all('.calendar i')).toHaveLength(2);
      expect(query('.unfinished')).toBeNull();
      expect(text(create())).toBe('Create 2 crop projects');
      await click(create());
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('projects');
      expect(await draft()).toBeUndefined();
    });

    it('has nothing to create before a crop is finished', async () => {
      await render(row('Leek'));
      await click(button('Review'));
      expect(text(create())).toBe('Nothing ready to create');
      expect(create().disabled).toBe(true);
      expect(text(query('.unfinished'))).toContain('Finish at least one');

      await click(button('Finish: Leek'));
      expectActive(query('[data-field="space"] mat-select'));
      await click(button('Done'));
      expect(text(query('h1'))).toBe('Review');
    });

    it('says a creation failed and tries the same one again', async () => {
      await render(ready('Radish'));
      await click(button('Review'));
      const call = vi.spyOn(service(), 'create').mockRejectedValueOnce(new Error('full'));
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));

      expect(text(query('.foot [role="alert"]'))).toContain('None was created');
      expectActive(query('.foot [role="alert"]'));
      expect(text(create())).toBe('Try again');
      expect(await projects()).toHaveLength(0);

      await click(create());
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(call.mock.calls[1]![1]).toBe(call.mock.calls[0]![1]);
      expect(await projects()).toHaveLength(1);
    });

    it('reports a creation that fails once the review is closed, there and in the review', async () => {
      await render(ready('Radish'));
      await click(button('Review'));
      let fail: (error: Error) => void = () => undefined;
      vi.spyOn(service(), 'create').mockReturnValueOnce(
        new Promise((_resolve, reject) => (fail = reject)),
      );
      await click(create());
      expect(text(create())).toBe('Creating…');
      await click(button('Back: Season draft'));
      fail(new Error('full'));
      await until(() => snack().includes('None was created'));
      expect(text(query('h1'))).toBe('Season draft');

      await click(button('Review'));
      expect(text(query('.foot [role="alert"]'))).toContain('None was created');
      await click(button('Back: Season draft'));
      await click(button('Review'));
      expect(query('.foot [role="alert"]')).toBeNull();
    });

    it('forgets a problem once seen when Finish leaves the review on desktop', async () => {
      wide.set(true);
      await render(ready('Radish'), row('Leek'));
      await click(button('Review and create'));
      vi.spyOn(service(), 'create').mockRejectedValueOnce(new Error('full'));
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      await click(button('Finish: Leek'));
      expectActive(query('[data-field="space"] mat-select'));
      await click(button('Review and create'));
      expect(query('.foot [role="alert"]')).toBeNull();
      expect(text(create())).toBe('Create the one ready');
    });

    it('stays when the gardener removed the refused crops', async () => {
      await render(ready('Radish'), row('Leek'));
      await click(button('Review'));
      let refuse: () => void = () => undefined;
      vi.spyOn(service(), 'create').mockReturnValueOnce(
        new Promise((resolve) => (refuse = () => resolve({ ok: false, failure: 'draft-changed' }))),
      );
      await click(create());
      await click(button('Back: Season draft'));
      refuse();
      await until(() => snack().includes('The draft changed in another tab.'));
      await click(button('More for Radish'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);

      await click(button('Review'));
      expect(text(query('h1'))).toBe('Review');
      expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
      expect(snack()).not.toContain('already created or removed');
      expect(url()).toBe('/');
    });

    it('shows a draft changed in another tab again, or leaves when its crops are gone', async () => {
      const [radish, leek] = [ready('Radish'), ready('Leek')];
      await render(radish, leek);
      await click(button('Review'));
      vi.spyOn(service(), 'create').mockResolvedValueOnce({ ok: false, failure: 'draft-changed' });
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
      expect(text(create())).toBe('Create 2 crop projects');

      // Another tab creates them.
      await service().create(season.gardenId, service().prepare([radish, leek]));
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(snack()).toContain('These crops were already created or removed in another tab.');
      expect(await projects()).toHaveLength(2);
    });

    it('stays with a crop being finished when the refused ones leave the draft', async () => {
      const radish = ready('Radish');
      await render(radish, row('Leek'));
      await click(button('Review'));
      vi.spyOn(service(), 'create').mockResolvedValueOnce({ ok: false, failure: 'draft-changed' });
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      await click(button('Finish: Leek'));
      await service().removeRow(season.gardenId, radish.id);
      await stable();
      expect(text(query('h1'))).toBe('Leek');
      expect(url()).toBe('/');
      expect(snack()).not.toContain('already created or removed');
    });

    it('reviews in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await render(ready('Radis', { repeat: { count: 2, weeksApart: 3 } }), row('Poireau'));
      await click(button('Vérifier'));
      expect(text(query('.sum'))).toBe('2 projets de culture prêts · 1 culture à compléter');
      expect(all('.month-heading').map(text)).toEqual(['Mars 2027 1', 'Avril 2027 1']);
      expect(text(query('.project__text'))).toContain('Semis 1 sur 2');
      expect(text(create())).toBe('Créer les 2 prêts');
    });
  });

  describe('leaving', () => {
    it('discards an empty draft at once and asks with crops', async () => {
      await render();
      const discard = async () => {
        await click(button('More for Season draft'));
        await click(button('Discard draft', document.body));
      };
      await discard();
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(dialog()).toBeNull();
      season.fixture.destroy();

      await render(ready('Radish'), row('Leek'));
      await discard();
      await until(() => !!dialog());
      expect(text(dialog())).toContain('Its 2 crops are deleted.');
      expectActive(button('Keep draft', dialog()!));
      await click(button('Keep draft', dialog()!));
      await until(() => !dialog());
      expect((await draft())?.rows).toHaveLength(2);

      await discard();
      await until(() => !!dialog());
      await click(button('Discard draft', dialog()!));
      await until(async () => (await draft()) === undefined);
      expect(snack()).toContain('Season draft discarded.');
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('no-draft');
    });

    it('goes back to the Plan page', async () => {
      await render(ready('Radish'));
      await click(button('Back: Plan'));
      await until(() => url() === `/plan/${season.gardenId}`);
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('closes only the discard dialog with Back and keeps the draft', async () => {
      const { live, back } = stubBack();
      await render(ready('Radish'));
      await click(button('More for Season draft'));
      await click(button('Discard draft', document.body));
      await until(() => !!dialog());
      expect(live()).toHaveLength(1);

      await back();
      await until(() => !dialog());
      expect(live()).toHaveLength(0);
      expect(text(query('h1'))).toBe('Season draft');
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('can be left again after a navigation that failed', async () => {
      await render(ready('Radish'));
      const navigate = vi
        .spyOn(TestBed.inject(Router), 'navigateByUrl')
        .mockResolvedValueOnce(false);
      await click(button('Back: Plan'));
      expect(url()).toBe('/');

      button('Back: Plan')!.click();
      button('Back: Plan')!.click();
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(navigate).toHaveBeenCalledTimes(2);
    });

    it('goes back once on a double tap', async () => {
      const router = TestBed.inject(Router);
      // Starts listening to the history, as the application does.
      router.initialNavigation();
      await router.navigateByUrl('/plan');
      await router.navigateByUrl(`/plan/${season.gardenId}`);
      await router.navigateByUrl(`/plan/${season.gardenId}/season`);
      await render(ready('Radish'));
      const back = vi.spyOn(TestBed.inject(Location), 'back');

      const arrow = button('Back: Plan')!;
      arrow.click();
      arrow.click();
      await until(() => url() === `/plan/${season.gardenId}`);
      expect(back).toHaveBeenCalledTimes(1);
    });

    it('goes to the Plan page when the garden is deleted in another tab', async () => {
      await render(ready('Radish'));
      await TestBed.inject(GardenService).deleteGarden(season.gardenId);
      await until(() => url() === '/plan');
    });
  });
});
