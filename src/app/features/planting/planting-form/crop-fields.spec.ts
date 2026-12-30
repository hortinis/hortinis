import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../../localization/app-language';
import { type PlantName } from '../../planting';
import { type EvidencePlanting } from '../../suggestion/catalog-evidence';
import { type CropCatalogState } from '../crop-catalog';
import { CropFields, type CropNames } from './crop-fields';

const catalog: CropCatalogState = {
  status: 'installed',
  release: 'r7',
  crops: [
    {
      subjectId: 'aubergine',
      names: { en: 'Aubergine', fr: 'Aubergine' },
      description: { en: 'A heat-loving crop.', fr: 'Une culture qui aime la chaleur.' },
      varieties: [
        {
          subjectId: 'beauty',
          names: { en: 'Black Beauty', fr: 'Black Beauty' },
          description: { en: 'Dark, oval fruit.', fr: 'Des fruits ovales et foncés.' },
        },
        { subjectId: 'plain', names: { en: 'Plain', fr: 'Plain' } },
      ],
    },
    {
      subjectId: 'chinese',
      names: { en: 'Chinese-type aubergine' },
      description: { en: 'A slender aubergine.', fr: 'Une aubergine fine.' },
      varieties: [{ subjectId: 'ping', names: { en: 'Ping', fr: 'Ping' } }],
    },
    { subjectId: 'japanese', names: { en: 'Japanese-type aubergine' }, varieties: [] },
  ],
};

@Component({
  imports: [CropFields],
  selector: 'hortinis-crop-fields-host',
  template: `<hortinis-crop-fields
    [fields]="fields"
    [catalog]="catalog()"
    [guideLink]="guideLink()"
    (openGuide)="opened.push($event)"
  />`,
})
class Host {
  readonly catalog = signal<CropCatalogState | undefined>(catalog);
  readonly guideLink = signal(false);
  readonly opened: EvidencePlanting[] = [];
  readonly model = signal<CropNames>({ cropText: '', crop: null, varietyText: '', variety: null });
  readonly fields = form(this.model);
}

describe('CropFields', () => {
  let fixture: ComponentFixture<Host>;

  const text = (element: Element | null | undefined) =>
    element?.textContent.replace(/\s+/g, ' ').trim();
  const options = () => Array.from(document.body.querySelectorAll<HTMLElement>('mat-option'));
  const inputs = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input'));

  async function type(index: number, value: string): Promise<void> {
    const input = inputs()[index]!;
    input.dispatchEvent(new FocusEvent('focusin'));
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function choose(name: RegExp): Promise<void> {
    options()
      .find((option) => name.test(text(option) ?? ''))!
      .click();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }],
    });
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('reads each crop as name, count, then description, with nothing for a missing one', async () => {
    await type(0, 'aubergine');

    expect(options().map(text)).toEqual([
      'Aubergine 2 varieties A heat-loving crop.',
      'Chinese-type aubergine 1 variety A slender aubergine.',
      'Japanese-type aubergine',
      'Use “aubergine” as your own crop',
    ]);
    expect(options()[2]!.querySelector('.option__description')).toBeNull();
  });

  it('follows a language switch, also under a name that is only in the other language', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await type(0, 'chinese');

    const option = options()[0]!;
    expect(text(option)).toBe(
      'Chinese-type aubergine EN nom anglais 1 variété Une aubergine fine.',
    );
    expect(option.querySelector('.option__name [lang]')?.getAttribute('lang')).toBe('en');
    expect(option.querySelector('.option__description')?.getAttribute('lang')).toBe('fr');

    TestBed.inject(AppLanguage).select('en');
    await fixture.whenStable();
    expect(text(options()[0])).toBe('Chinese-type aubergine 1 variety A slender aubergine.');
    expect(options()[0]!.querySelector('.option__description')?.getAttribute('lang')).toBe('en');
  });

  it('keeps only the name in the crop and variety fields', async () => {
    await type(0, 'aubergine');
    await choose(/^Aubergine/);
    expect(inputs()[0]!.value).toBe('Aubergine');

    await type(1, '');
    expect(options().map(text)).toEqual(['Black Beauty Dark, oval fruit.', 'Plain']);
    await choose(/^Black Beauty/);
    expect(inputs()[1]!.value).toBe('Black Beauty');
    expect(fixture.componentInstance.model()).toMatchObject({
      crop: { source: 'catalog', subjectId: 'aubergine' },
      variety: { source: 'catalog', subjectId: 'beauty' },
    });
  });

  it('searches names only and still offers an own name', async () => {
    await type(0, 'slender');

    expect(options().map(text)).toEqual(['Use “slender” as your own crop']);
    await choose(/own crop/);
    expect(fixture.componentInstance.model()).toMatchObject({ cropText: 'slender', crop: null });
  });

  describe('while the catalog loads', () => {
    const element = () => fixture.nativeElement as HTMLElement;
    const own = () => Array.from(element().querySelectorAll('.own')).map(text);
    const hints = () => Array.from(element().querySelectorAll('mat-hint')).map(text);
    const aubergine: PlantName = {
      source: 'catalog',
      subjectId: 'aubergine',
      release: 'r7',
      names: { en: 'Aubergine', fr: 'Aubergine' },
    };

    async function arrive(state: CropCatalogState | undefined): Promise<void> {
      fixture.componentInstance.catalog.set(state);
      await fixture.whenStable();
    }

    async function hold(names: Partial<CropNames>): Promise<void> {
      fixture.componentInstance.model.update((model) => ({ ...model, ...names }));
      await fixture.whenStable();
    }

    /** Each field with a text that finds one name, and what the form holds before it is typed. */
    const cases = [
      {
        name: 'crop',
        index: 0,
        query: 'japan',
        found: ['Japanese-type aubergine', 'Use “japan” as your own crop'],
        chosen: { crop: { source: 'catalog', subjectId: 'japanese', release: 'r7' } },
        before: {},
        withText: { cropText: 'japan' },
        withChoice: { cropText: 'Aubergine', crop: aubergine },
        withOther: { cropText: 'Leek' },
      },
      {
        name: 'variety',
        index: 1,
        query: 'beau',
        found: ['Black Beauty Dark, oval fruit.', 'Use “beau” as your own variety'],
        chosen: { variety: { source: 'catalog', subjectId: 'beauty', release: 'r7' } },
        before: { cropText: 'Aubergine', crop: aubergine },
        withText: { cropText: 'Aubergine', crop: aubergine, varietyText: 'beau' },
        withChoice: {
          cropText: 'Aubergine',
          crop: aubergine,
          varietyText: 'Plain',
          variety: { ...aubergine, subjectId: 'plain', names: { en: 'Plain', fr: 'Plain' } },
        },
        withOther: { varietyText: 'Pla' },
      },
    ];

    beforeEach(() => arrive(undefined));

    describe.each(cases)('the $name field', (item) => {
      const { index, query, found } = item;

      it('lists the text typed before the catalog arrived, to choose from', async () => {
        await hold(item.before);
        await type(index, query);
        expect(options()).toEqual([]);

        await arrive(catalog);
        expect(options().map(text)).toEqual(found);
        expect(own()).toEqual([]);

        options()[0]!.click();
        await fixture.whenStable();
        expect(fixture.componentInstance.model()).toMatchObject(item.chosen);
        expect(own()).toEqual([]);
      });

      it('opens nothing without focus, and marks the own name', async () => {
        await hold(item.before);
        await type(index, query);
        inputs()[index]!.blur();
        await arrive(catalog);

        expect(options()).toEqual([]);
        expect(own()).toEqual(['own name']);
      });

      it('lists the text when focus comes back before the catalog arrives', async () => {
        await hold(item.before);
        await type(index, query);
        inputs()[index]!.blur();
        inputs()[index]!.focus();
        await arrive(catalog);

        expect(options().map(text)).toEqual(found);
      });

      it('opens nothing for an empty field', async () => {
        await hold(item.before);
        await type(index, query);
        await type(index, '');
        await arrive(catalog);

        expect(options()).toEqual([]);
      });

      it('opens nothing for a text that was there from the start', async () => {
        await hold(item.withText);
        inputs()[index]!.focus();
        await arrive(catalog);

        expect(options()).toEqual([]);
        expect(own()).toEqual(['own name']);
      });

      it('opens nothing for a chosen name', async () => {
        await hold(item.withChoice);
        inputs()[index]!.focus();
        await arrive(catalog);

        expect(options()).toEqual([]);
        expect(own()).toEqual([]);
      });

      it('opens nothing once the form holds the text of another crop', async () => {
        await hold(item.before);
        await type(index, query);
        await hold(item.withOther);
        await arrive(catalog);

        expect(options()).toEqual([]);
      });

      it('stays closed when only the descriptions arrive after it was closed', async () => {
        await hold(item.before);
        await type(index, query);
        await arrive(catalog);
        expect(options()).not.toEqual([]);

        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
        );
        await fixture.whenStable();
        expect(options()).toEqual([]);
        expect(own()).toEqual(['own name']);

        await arrive({ ...catalog });
        expect(options()).toEqual([]);
      });
    });

    it('says that no catalog is installed only once that is known', async () => {
      const search = 'Search the catalog or type your own name.';
      expect(hints()).toEqual([search]);
      await arrive(catalog);
      expect(hints()).toEqual([search]);
      await arrive({ status: 'none' });
      expect(hints()).toEqual(['No plant catalog is installed. Type the crop name.']);

      await type(0, 'Pepper');
      expect(options()).toEqual([]);
      expect(fixture.componentInstance.model()).toMatchObject({ cropText: 'Pepper', crop: null });
    });

    it('says that a crop has no varieties only once the catalog is installed', async () => {
      const variety = () => hints()[1];
      const choose = 'Choose a catalog variety or type your own.';
      await hold({ cropText: 'Aubergine', crop: aubergine });
      expect(variety()).toBe(choose);
      await arrive(catalog);
      expect(variety()).toBe(choose);

      await hold({ crop: { ...aubergine, subjectId: 'japanese' } });
      expect(variety()).toBe('The catalog has no varieties for this crop. You can type your own.');
      await arrive(undefined);
      expect(variety()).toBe(choose);
      await arrive({ status: 'none' });
      expect(variety()).toBeUndefined();
    });
  });

  describe('the growing guide row', () => {
    const row = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        'hortinis-guide-link button',
      );

    async function chooseAubergine(): Promise<void> {
      await type(0, 'aubergine');
      await choose(/^Aubergine/);
    }

    it('names and opens the catalog crop, then its variety', async () => {
      fixture.componentInstance.guideLink.set(true);
      await fixture.whenStable();
      expect(row()).toBeNull();

      await chooseAubergine();
      expect(text(row())).toBe('Growing guide Aubergine');

      await type(1, '');
      await choose(/^Black Beauty/);
      expect(text(row())).toBe('Growing guide Aubergine · Black Beauty');
      row()!.click();
      expect(fixture.componentInstance.opened).toMatchObject([
        { crop: { subjectId: 'aubergine' }, variety: { subjectId: 'beauty' } },
      ]);
    });

    it('names the crop alone for a variety the gardener named', async () => {
      fixture.componentInstance.guideLink.set(true);
      await chooseAubergine();
      await type(1, 'Grandma’s');
      await choose(/own variety/);

      expect(text(row())).toBe('Growing guide Aubergine');
      row()!.click();
      expect(fixture.componentInstance.opened).toEqual([
        { crop: expect.objectContaining({ subjectId: 'aubergine' }) as unknown },
      ]);
    });

    it('goes away for an own crop and once the crop is cleared', async () => {
      fixture.componentInstance.guideLink.set(true);
      await chooseAubergine();
      expect(row()).not.toBeNull();

      await type(0, '');
      expect(row()).toBeNull();

      await type(0, 'slender');
      await choose(/own crop/);
      expect(row()).toBeNull();
    });

    it('stays while the catalog is read again, and goes away without one', async () => {
      fixture.componentInstance.guideLink.set(true);
      await chooseAubergine();
      fixture.componentInstance.catalog.set(undefined);
      await fixture.whenStable();
      expect(row()).not.toBeNull();

      fixture.componentInstance.catalog.set({ status: 'none' });
      await fixture.whenStable();
      expect(row()).toBeNull();
    });

    it('is not offered unless the form asks for it', async () => {
      await chooseAubergine();
      expect(row()).toBeNull();
    });
  });
});
