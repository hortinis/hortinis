import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter } from '@angular/router';
import { type FixtureOptions, previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type CropProjectInput, type ProjectView } from '../crop-project';
import { GardenService } from '../garden/garden-service';
import { GuideDialogs } from '../guide/guide-dialogs';
import { PlantingService } from '../planting/planting-service';
import { type SeasonRow } from '../season-draft';
import { SeasonService } from '../season/season-service';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { CropProjectService } from './crop-project-service';
import { ProjectDialogs } from './project-dialogs';

describe('ProjectDialogs', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let north: HortinisUuid;
  let spinach: HortinisUuid;
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialogs = () =>
    Array.from(document.body.querySelectorAll<HTMLElement>('mat-dialog-container'));
  const top = () => dialogs().at(-1)!;
  const button = (name: string, root: ParentNode = top()) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    );
  /** The text of each part, for parts laid out apart without spaces between them. */
  const parts = (root: Element | null | undefined, selector: string) =>
    Array.from(root?.querySelectorAll(selector) ?? [], text);
  const snackBar = () => text(document.body.querySelector('mat-snack-bar-container'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function until(done: () => boolean | Promise<boolean>): Promise<void> {
    for (let index = 0; index < 100 && !(await done()); index++) {
      await stable();
    }
    expect(await done()).toBe(true);
  }

  async function project(input: Partial<CropProjectInput> = {}): Promise<HortinisUuid> {
    const id = generateUuidV7();
    const created = await TestBed.inject(CropProjectService).create(gardenId, id, {
      spaceId: north,
      crop: { source: 'own', name: 'French bean' },
      variety: { source: 'own', name: 'Contender' },
      start: 'sown',
      window: { start: '2026-05-10' as LocalDate, end: '2026-05-31' as LocalDate },
      wait: false,
      ...input,
    });
    if (!created.ok) throw new Error(created.failure);
    return id;
  }

  async function view(id: HortinisUuid): Promise<ProjectView> {
    const service = TestBed.inject(CropProjectService);
    const read = TestBed.runInInjectionContext(() =>
      service.project(
        () => gardenId,
        () => id,
      ),
    );
    await until(() => read.value() !== undefined);
    return read.value()!;
  }

  async function openScreen(id: HortinisUuid): Promise<void> {
    void TestBed.inject(ProjectDialogs).open(gardenId, id);
    await until(() => !!top()?.querySelector('hortinis-project-detail'));
  }

  const message = () => document.body.querySelector<HTMLElement>('mat-snack-bar-container')!;
  const amount = () => top().querySelector<HTMLInputElement>('.amount input')!;

  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  /** Records 40 of the 60 plants planned. */
  async function recordFewer(id: HortinisUuid) {
    const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
    await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
    await type(amount(), '40');
    button('Record planting')!.click();
    return (await recorded)!;
  }

  const lettuce = (input: Partial<CropProjectInput> = {}) =>
    project({
      crop: { source: 'own', name: 'Lettuce' },
      variety: undefined,
      start: 'planted',
      amount: 60,
      ...input,
    });

  const plantingCount = () => database.table('planting').count();

  beforeEach(async () => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-project-dialogs-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([{ path: 'walk/:gardenId/:spaceId', children: [] }]),
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
    const created = await TestBed.inject(SpaceService).createSpace(gardenId, { name: 'North bed' });
    if (!created.ok) throw new Error(created.failure);
    north = created.value.id;
    await TestBed.inject(SpaceService).placeSpace(gardenId, north, {
      x: 0.5,
      y: 0.5,
      width: 6,
      length: 1.2,
    });
    spinach = generateUuidV7();
    await TestBed.inject(PlantingService).add(gardenId, spinach, {
      spaceId: north,
      crop: { source: 'own', name: 'Spinach' },
      start: 'sown',
      date: '2026-03-02' as LocalDate,
    });
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    await stable();
    database.close();
    await database.delete();
  });

  describe('the project screen', () => {
    it('shows a waiting project with its planned window and where it goes', async () => {
      await openScreen(await project({ wait: true }));

      const screen = top();
      expect(screen.querySelector('.sheet__head button')?.getAttribute('aria-label')).toBe('Close');
      expect(text(screen.querySelector('.head'))).toBe(
        'Crop project French bean · Contender Sow · North bed',
      );
      expect(parts(screen.querySelector('.box--waiting'), 'p, button')).toEqual([
        'Waiting for: Spinach',
        'Waiting for Spinach to be cleared from North bed.',
        'Open North bed to clear them',
      ]);
      expect(parts(screen.querySelector('.facts'), 'dt, dd')).toEqual([
        'Planned window',
        '10–31 May',
        'To do',
        'Sow',
        'Where',
        'North bed Whole space',
      ]);
      expect(screen.querySelector('hortinis-garden-plan')).not.toBeNull();
      // An own crop has no catalog windows, so the project shows none.
      expect(screen.querySelector('hortinis-catalog-windows')).toBeNull();
      expect(button('Reschedule')).toBeDefined();
      expect(button('Record sowing')).toBeDefined();
    });

    it('offers the growing guide of a catalog crop after its facts, and not of an own crop', async () => {
      const guide = vi.spyOn(TestBed.inject(GuideDialogs), 'open').mockResolvedValue();
      TestBed.inject(CatalogEvidenceService).windows = () =>
        ({
          value: signal({ status: 'no-windows', release: '1.0.0' }),
          hasValue: () => true,
          error: signal(undefined),
        }) as unknown as ReturnType<CatalogEvidenceService['windows']>;
      const id = await project({
        crop: {
          source: 'catalog',
          subjectId: 'bean',
          release: '1.0.0',
          names: { en: 'Bush bean', fr: 'Haricot nain' },
        },
      });
      await openScreen(id);

      const row = top().querySelector<HTMLElement>('hortinis-guide-link')!;
      expect(text(row)).toBe('Growing guide Bush bean · Contender');
      expect(row.previousElementSibling?.className).toBe('facts');
      row.querySelector('button')!.click();
      expect(guide.mock.calls[0]?.[0]).toMatchObject({
        crop: { subjectId: 'bean' },
        variety: { name: 'Contender' },
      });

      TestBed.inject(MatDialog).closeAll();
      await until(() => !dialogs().length);
      await openScreen(await project());
      expect(top().querySelector('hortinis-guide-link')).toBeNull();
    });

    it('offers no growing guide without a catalog', async () => {
      await openScreen(
        await project({
          crop: {
            source: 'catalog',
            subjectId: 'bean',
            release: '1.0.0',
            names: { en: 'Bush bean', fr: 'Haricot nain' },
          },
        }),
      );
      await until(() => !top().querySelector('hortinis-guide-link'));
    });

    it('says a project is ready once what it waited for is cleared', async () => {
      const id = await project({ wait: true });
      await TestBed.inject(PlantingService).clear(spinach, '2026-05-11' as LocalDate);
      await openScreen(id);

      expect(text(top().querySelector('.box--ready'))).toBe(
        'North bed is clear. Ready when you are.',
      );
    });

    it('says when the window has ended, and lists earlier windows', async () => {
      const id = await project({
        window: { start: '2026-04-20' as LocalDate, end: '2026-05-05' as LocalDate },
      });
      await TestBed.inject(CropProjectService).reschedule(gardenId, id, {
        start: '2026-04-25' as LocalDate,
        end: '2026-05-08' as LocalDate,
      });
      await openScreen(id);

      expect(text(top().querySelector('.box--late'))).toBe(
        'The window ended Fri 8 May. Record it if you did it, or reschedule.',
      );
      expect(text(top().querySelector('.facts dd'))).toBe(
        '25 April – 8 May Moved from 20 April – 5 May on Tue 12 May',
      );
    });

    it('shows a done project without Delete, its planned window and actual day apart', async () => {
      const id = await project();
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-11' as LocalDate,
      );
      await openScreen(id);

      expect(text(top().querySelector('.recorded'))).toBe('Sown Mon 11 May');
      expect(parts(top().querySelector('.facts'), 'dt, dd')).toEqual([
        'Planned window',
        '10–31 May',
        'Sown',
        'Mon 11 May',
        'Where',
        'North bed Whole space',
      ]);
      expect(top().querySelector('button[aria-label="More for this crop project"]')).toBeNull();
      expect(button('Open the planting')).toBeDefined();
      expect(button('Record sowing')).toBeUndefined();
    });

    it('keeps the offer on the done project until the rest is planned', async () => {
      const id = await lettuce();
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-12' as LocalDate,
        40,
      );
      await openScreen(id);
      const detail = () => top().querySelector('hortinis-project-detail');
      expect(text(detail()?.querySelector('.remaining'))).toBe(
        '40 of 60 plants planted Plan the remaining 20',
      );
      expect(parts(detail(), '.facts dt')).toEqual([
        'Planned window',
        'Planted',
        'Planned amount',
        'Plants planted',
        'Where',
      ]);
      expect(parts(detail(), '.facts dd').slice(2, 4)).toEqual(['60 plants', '40']);

      const offer = button('Plan the remaining 20')!;
      offer.focus();
      offer.click();
      await until(() => !!top().querySelector('hortinis-project-form'));
      await until(() => !!button('Cancel'));
      button('Cancel')!.click();
      await until(() => dialogs().length === 1);
      expect(await database.table('cropProject').count()).toBe(1);
      expect(document.activeElement).toBe(offer);

      offer.click();
      await until(() => !!top().querySelector('hortinis-project-form'));
      await until(() => !!button('Save project'));
      button('Save project')!.click();
      await until(() => dialogs().length === 1 && !detail()?.querySelector('.remaining'));
      await until(() => document.activeElement === detail()?.querySelector('.head__name'));
    });

    it('shows a repeat, its goal and how it was estimated', async () => {
      const id = await project();
      await database.table('cropProject').update(id, {
        goal: { kind: 'area', squareMetres: 2 },
        repeat: { index: 2, count: 4 },
        evidence: {
          spacing: { source: 'own', withinRow: 10, betweenRows: 20 },
          yield: { kind: 'missing', reason: 'no-yield' },
        },
      });
      await openScreen(id);
      expect(text(top().querySelector('.head__sub'))).toBe('Sow · North bed · Sowing 2 of 4');
      expect(parts(top(), '.facts dd')).toContain('2 m²');
      button('How this is estimated')!.click();
      await stable();
      expect(text(top().querySelector('hortinis-project-estimate .step'))).toBe(
        'Plants: 2 m² × 50 plants/m² = 100',
      );
      // The screen's own list of windows offers no dates to use.
      expect(button('Use these dates')).toBeUndefined();
    });

    it('still explains its estimate in both languages once another catalog replaced its own', async () => {
      const install = (options: FixtureOptions) =>
        TestBed.inject(CatalogPreviewService).import(
          [...previewFixture(options)].map(([name, bytes]) => ({
            name,
            size: bytes.length,
            arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
          })),
          new AbortController().signal,
        );
      await install({ gardenSeason: true });
      const season = TestBed.inject(SeasonService);
      const row: SeasonRow = {
        id: generateUuidV7(),
        crop: {
          source: 'catalog',
          subjectId: 'season_crop',
          release: '1.0.0',
          names: { en: 'Season crop', fr: 'Culture de saison' },
        },
        start: 'sown',
        spaceId: north,
        dates: 'no-date',
        entry: { kind: 'harvest', kilograms: 10 },
      };
      expect(await season.addRow(gardenId, row)).toEqual({ ok: true });
      const creation = season.prepare([row]);
      expect(await season.create(gardenId, creation)).toEqual({ ok: true });

      // The new release has neither the crop nor its yield and spacings.
      await install({ version: '2.0.0' });
      await openScreen(creation.rows[0]!.projectIds[0]!);
      button('How this is estimated')!.click();
      await stable();
      const how = () => text(top().querySelector('hortinis-project-estimate')).replace(/⁠/g, '');
      for (const part of [
        'Area: 10 kg ÷ 5–8 kg/m² = 1.3–2 m²',
        'Root, total fresh weight before grading',
        'Growing system: In-ground market garden',
        'The catalog’s default spacing when sown',
        'Crop · Season crop',
        'Curator accepted Catalog 1.0.0',
      ]) {
        expect(how()).toContain(part);
      }
      expect(how()).not.toContain('2.0.0');

      TestBed.inject(AppLanguage).select('fr');
      await stable();
      for (const part of [
        '10 kg ÷ 5–8 kg/m² = 1,3–2 m²',
        'Racine, poids frais total avant tri',
        'Système de culture : maraîchage en pleine terre',
        'Culture de saison',
        '1.0.0',
      ]) {
        expect(how()).toContain(part);
      }
    });

    it('deletes a project not done at once', async () => {
      await openScreen(await project());

      top().querySelector<HTMLElement>('button[aria-label="More for this crop project"]')!.click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('[mat-menu-item]'))
        .find((element) => text(element) === 'Delete')!
        .click();
      await until(() => dialogs().length === 0);
      expect(await database.table('cropProject').count()).toBe(0);
      expect(snackBar()).toBe('Crop project deleted.');
    });

    it('reads in French, joining the plantings it waits for as French does', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await TestBed.inject(PlantingService).add(gardenId, generateUuidV7(), {
        spaceId: north,
        crop: { source: 'own', name: 'Radish' },
        start: 'sown',
        date: '2026-03-02' as LocalDate,
      });
      await openScreen(await project({ wait: true }));

      expect(text(top().querySelector('h2'))).toBe('Projet de culture');
      expect(text(top().querySelector('.box__title'))).toBe('En attente de : Spinach et Radish');
      expect(button('Noter le semis')).toBeDefined();
      expect(button('Déplacer la période')).toBeDefined();
    });
  });

  describe('Delete', () => {
    it('says a done project could not be deleted, and lets an unexpected error through', async () => {
      const id = await project();
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-11' as LocalDate,
      );
      const dialogs = TestBed.inject(ProjectDialogs);
      await expect(dialogs.delete(gardenId, await view(id))).resolves.toBe(false);
      await until(() => snackBar() === 'Could not delete the project.');

      vi.spyOn(TestBed.inject(CropProjectService), 'delete').mockRejectedValueOnce(
        new Error('bug'),
      );
      await expect(dialogs.delete(gardenId, await view(id))).rejects.toThrow('bug');
    });
  });

  describe('Reschedule', () => {
    it('moves the window and keeps the one it had', async () => {
      const id = await project();
      const moved = TestBed.inject(ProjectDialogs).reschedule(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-reschedule-project h2')));

      expect(text(top().querySelector('.now'))).toBe('Now: 10–31 May');
      top().querySelector<HTMLInputElement>('hortinis-window-date-field.end input')!.click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('.mat-calendar-body-cell'))
        .find((element) => text(element) === '20')!
        .click();
      await stable();
      button('Reschedule')!.click();

      expect((await moved)?.window).toEqual({ start: '2026-05-10', end: '2026-05-20' });
      expect((await view(id)).project.earlierWindows).toEqual([
        { start: '2026-05-10', end: '2026-05-31', movedOn: '2026-05-12' },
      ]);
      await until(() => snackBar() === 'Rescheduled to 10–20 May.');
    });

    it('refuses an end before the start, with focus on the end, and writes nothing', async () => {
      const id = await project();
      const moved = TestBed.inject(ProjectDialogs).reschedule(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-reschedule-project h2')));

      const end = top().querySelector<HTMLInputElement>('hortinis-window-date-field.end input')!;
      end.click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('.mat-calendar-body-cell'))
        .find((element) => text(element) === '5')!
        .click();
      await stable();
      button('Reschedule')!.click();
      await until(
        () =>
          text(top().querySelector('hortinis-window-date-field.end mat-error')) ===
          'The end must be on or after the start.',
      );

      expect(document.activeElement).toBe(end);
      expect(dialogs()).toHaveLength(1);
      expect((await view(id)).project.window).toEqual({ start: '2026-05-10', end: '2026-05-31' });
      expect((await view(id)).project.earlierWindows).toEqual([]);
      TestBed.inject(MatDialog).closeAll();
      expect(await moved).toBeUndefined();
    });

    it('closes without writing for the same window', async () => {
      const id = await project();
      const moved = TestBed.inject(ProjectDialogs).reschedule(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-reschedule-project h2')));
      button('Reschedule')!.click();

      expect(await moved).toBeUndefined();
      expect((await view(id)).project.earlierWindows).toEqual([]);
    });
  });

  describe('Record', () => {
    it('records the sowing once, even tapped twice, and Undo reopens the project', async () => {
      const id = await project();
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));

      expect(text(top().querySelector('h2'))).toBe('Record sowing');
      expect(text(top().querySelectorAll('.note')[0])).toBe(
        'Adds French bean · Contender to North bed, sown Tue 12 May. The project moves to Done.',
      );
      const save = button('Record sowing')!;
      save.click();
      save.click();
      const planting = await recorded;
      expect(planting?.date).toBe('2026-05-12');
      expect(await plantingCount()).toBe(2);
      expect((await view(id)).project.recorded?.plantingId).toBe(planting?.id);
      await until(() => snackBar() === 'French bean · Contender sown in North bed. Undo');

      button('Undo', document.body.querySelector('mat-snack-bar-container')!)!.click();
      await until(async () => !(await view(id)).project.recorded);
      expect(await plantingCount()).toBe(1);
    });

    it('keeps a planting recorded in another tab, and offers no Undo for it', async () => {
      const id = await project();
      const stale = await view(id);
      const first = generateUuidV7();
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        first,
        '2026-05-11' as LocalDate,
      );
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, stale);
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));

      button('Record sowing')!.click();
      expect((await recorded)?.id).toBe(first);
      await until(
        () =>
          snackBar() ===
          'French bean · Contender was already recorded in North bed. Nothing was added.',
      );
      expect(document.body.querySelector('mat-snack-bar-container button')).toBeNull();
      expect(await plantingCount()).toBe(2);
    });

    it('fills in the planned amount, warns of fewer and offers to plan the rest', async () => {
      const id = await lettuce();
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
      expect(amount().value).toBe('60');
      expect(text(top().querySelector('.amount mat-label'))).toBe('Plants planted (optional)');
      expect(text(top().querySelector('.amount mat-hint'))).toBe('Planned: 60 plants');
      expect(top().querySelector('.fewer')).toBeNull();

      await type(amount(), '2.5');
      button('Record planting')!.click();
      await stable();
      expect(text(top().querySelector('mat-error'))).toBe(
        'Enter a whole number from 1 to 100,000, like 60.',
      );
      expect(document.activeElement).toBe(amount());

      await type(amount(), '40');
      expect(text(top().querySelector('.fewer'))).toBe(
        '20 fewer than the 60 planned. After recording, you can plan the rest.',
      );
      button('Record planting')!.click();
      expect((await recorded)?.amount).toBe(40);
      await until(
        () =>
          snackBar() === '40 plants of Lettuce planted in North bed. Plan the remaining 20 Undo',
      );
      expect((await view(id)).project.amount).toBe(60);

      button('Plan the remaining 20', message())!.click();
      await until(() => !!top()?.querySelector('hortinis-project-form'));
      expect(top().querySelector<HTMLInputElement>('.field--amount input')!.value).toBe('20');
      button('Save project')!.click();
      await until(async () => (await database.table('cropProject').count()) === 2);
      await until(async () => (await view(id)).remaining === undefined);
    });

    it.each([
      ['', undefined],
      ['60', 60],
      ['80', 80],
    ])('makes no offer with an amount of "%s"', async (typed, stored) => {
      const id = await lettuce();
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
      await type(amount(), typed);
      expect(top().querySelector('.fewer')).toBeNull();
      button('Record planting')!.click();

      expect((await recorded)?.amount).toBe(stored);
      await until(() => snackBar() === 'Lettuce planted in North bed. Undo');
    });

    it('starts empty for a goal and makes no offer', async () => {
      const id = await project();
      await database.table('cropProject').update(id, { goal: { kind: 'harvest', kilograms: 10 } });
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
      expect(amount().value).toBe('');
      expect(text(top().querySelector('.amount mat-label'))).toBe('Seeds sown (optional)');
      expect(text(top().querySelector('.amount mat-hint'))).toBe('Planned: 10 kg');
      await type(amount(), '5');
      button('Record sowing')!.click();
      await recorded;
      await until(() => snackBar() === 'French bean · Contender sown in North bed. Undo');
    });

    it('names the second project when Undo follows planning the rest, and deletes nothing', async () => {
      const id = await lettuce();
      await recordFewer(id);
      await until(() => !!button('Undo', message()));
      // Another tab plans the rest while the message shows.
      const rest = await lettuce({ amount: 20, remainderOf: id });
      button('Undo', message())!.click();
      await until(
        () =>
          snackBar() ===
          'Recording undone. The second project, 20 plants of Lettuce, stays on the plan.',
      );
      expect((await view(id)).project).toMatchObject({ amount: 60 });
      expect((await view(id)).project.recorded).toBeUndefined();
      expect((await view(rest)).project.amount).toBe(20);

      // Recorded again, the rest is already planned.
      void TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!top()?.querySelector('.amount') && amount().value === '60');
      await type(amount(), '40');
      expect(text(top().querySelector('.fewer'))).toBe('20 fewer than the 60 planned.');
      button('Record planting')!.click();
      await until(() => snackBar() === 'Lettuce planted in North bed. Undo');
    });

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      const id = await lettuce({ crop: { source: 'own', name: 'Laitue' } });
      void TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
      expect(text(top().querySelector('.amount mat-label'))).toBe(
        'Plants mis en place (facultatif)',
      );
      await type(amount(), '40');
      expect(text(top().querySelector('.fewer'))).toBe(
        '20 de moins que prévu (60). Une fois noté, vous pourrez prévoir le reste.',
      );
      button('Noter la plantation')!.click();
      await until(
        () =>
          snackBar() === 'Planté dans North bed : Laitue, 40 plants. Prévoir le reste : 20 Annuler',
      );
    });

    it('opens and offers the rest when the second project cannot be read', async () => {
      const id = await lettuce();
      const read = vi
        .spyOn(TestBed.inject(CropProjectService), 'remainderProject')
        .mockRejectedValue(new Error('read failed'));
      expect((await recordFewer(id)).amount).toBe(40);
      await until(() => !!button('Plan the remaining 20', message()));

      // Undo reopens the project, without a message about a second one.
      read.mockClear();
      button('Undo', message())!.click();
      await until(async () => !(await view(id)).project.recorded);
      await until(() => read.mock.calls.length === 1 && !message());
    });

    it('says nothing about a second project already recorded when undone', async () => {
      const id = await lettuce();
      await recordFewer(id);
      await until(() => !!button('Undo', message()));
      const rest = await lettuce({ amount: 20, remainderOf: id });
      const service = TestBed.inject(CropProjectService);
      await service.record(gardenId, rest, generateUuidV7(), '2026-05-12' as LocalDate, 20);
      const read = vi.spyOn(service, 'remainderProject');
      button('Undo', message())!.click();
      await until(async () => !(await view(id)).project.recorded);
      await until(() => read.mock.calls.length === 1 && !message());
      await stable();
      expect(message()).toBeNull();
      expect((await view(rest)).project.recorded).toBeDefined();
    });

    it('says when Undo fails, and keeps the recording', async () => {
      const id = await lettuce();
      const undone = vi.fn();
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id), undone);
      await until(() => !!top()?.querySelector('.amount') && amount().value === '60');
      button('Record planting')!.click();
      await recorded;
      await until(() => !!button('Undo', message()));
      vi.spyOn(TestBed.inject(PlantingService), 'remove').mockRejectedValueOnce(
        new Error('write failed'),
      );
      button('Undo', message())!.click();
      await until(() => snackBar() === 'Could not undo.');
      expect(undone).not.toHaveBeenCalled();
      expect((await view(id)).project.recorded).toBeDefined();
    });

    it('accepts an English thousands comma', async () => {
      const id = await lettuce({ amount: 2000 });
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));
      await type(amount(), '1,000');
      expect(text(top().querySelector('.fewer'))).toContain('1,000 fewer than the 2,000 planned.');
      button('Record planting')!.click();
      expect((await recorded)?.amount).toBe(1000);
    });

    it('keeps the day after a failed write and records on Try again', async () => {
      const id = await project();
      const service = TestBed.inject(CropProjectService);
      vi.spyOn(service, 'record').mockRejectedValueOnce(new Error('write failed'));
      const recorded = TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));

      button('Record sowing')!.click();
      await until(() => !!top().querySelector('.alert'));
      expect(text(top().querySelector('.alert'))).toBe(
        'Could not record the sowing. Nothing was saved.',
      );
      button('Try again')!.click();
      expect((await recorded)?.date).toBe('2026-05-12');
    });

    it('shows a refused future day under the day field', async () => {
      const id = await project();
      vi.spyOn(TestBed.inject(CropProjectService), 'record').mockResolvedValueOnce({
        ok: false,
        failure: 'date-in-future',
      });
      void TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));

      button('Record sowing')!.click();
      await until(() => !!top().querySelector('mat-error'));
      expect(text(top().querySelector('hortinis-past-date-field mat-error'))).toBe(
        'Choose today or an earlier day.',
      );
      expect(top().querySelector('.alert')).toBeNull();
    });

    it('says what stays in the space when recording while waiting', async () => {
      const id = await project({ wait: true });
      void TestBed.inject(ProjectDialogs).record(gardenId, await view(id));
      await until(() => !!text(top()?.querySelector('hortinis-record-project h2')));

      expect(text(top().querySelectorAll('.note')[0])).toBe(
        'Spinach is still in North bed. Recording doesn’t clear it.',
      );
    });
  });
});
