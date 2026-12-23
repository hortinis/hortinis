import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type Guide, type GuideItem, type GuidePart, type GuideSection } from '../guide';
import { type PlantName } from '../planting';
import { CatalogEvidenceService, type EvidencePlanting } from '../suggestion/catalog-evidence';
import { GuideDialogs } from './guide-dialogs';

const both = (en: string, fr = `${en} (fr)`) => ({ en, fr });
const crop: PlantName = {
  source: 'catalog',
  subjectId: 'onion',
  release: '2026.1',
  names: { en: 'Onion', fr: 'Oignon' },
};
const variety: PlantName = { source: 'own', name: 'Gold' };

const item = (factId: string, part: Partial<GuidePart>): GuideItem => ({
  factId,
  groups: [
    {
      relationship: 'independent',
      parts: [{ title: { kind: 'care', code: 'mulch' }, details: [], ...part }],
    },
  ],
  details: [{ label: 'setting', value: { kind: 'texts', texts: [both('Field', 'Champ')] } }],
  source: { label: 'seeds.example', url: 'https://seeds.example/onion' },
  reviewStatus: 'accepted',
});

const section = (id: GuideSection['id'], ...items: GuideItem[]): GuideSection => ({
  id,
  scopes: [
    { scope: 'crop', subjectId: 'onion', subjectNames: { en: 'Onion', fr: 'Oignon' }, items },
  ],
});

const care = section(
  'care',
  item('c1', { strength: 'prohibited', text: both('Never prune.', 'Ne jamais tailler.') }),
  item('c2', { title: { kind: 'care', code: 'new-code' }, strength: 'optional' }),
);
const harvest = section(
  'harvest',
  item('h1', {
    title: { kind: 'operation', code: 'storage-rating' },
    text: both('Keeps.', 'Se garde.'),
    details: [
      {
        label: 'rating',
        value: { kind: 'rating', text: both('Moyenne', 'Moyenne'), score: 5, french: true },
      },
      {
        label: 'time-to-harvest',
        start: 'sowing',
        value: {
          kind: 'quantity',
          quantity: { minimum: 8, maximum: 10, unit: 'wk', qualifier: 'approximate' },
        },
      },
      {
        label: 'temperature',
        value: { kind: 'quantity', quantity: { minimum: -1, maximum: 0, unit: 'Cel' } },
      },
      {
        label: 'height',
        value: { kind: 'quantity', quantity: { minimum: 1, unit: 'in' } },
      },
    ],
  }),
);
const full: Guide = {
  status: 'guide',
  release: '2026.12',
  sections: [care, harvest],
  empty: ['watering'],
  note: 'own-variety',
};

/** Stands in for the browser's CloseWatcher; Back asks the newest one to close. */
class FakeCloseWatcher extends EventTarget {
  static readonly open: FakeCloseWatcher[] = [];

  constructor() {
    super();
    FakeCloseWatcher.open.push(this);
  }

  static back(): void {
    const watcher = this.open.at(-1);
    watcher?.destroy();
    watcher?.dispatchEvent(new Event('close'));
  }

  destroy(): void {
    const index = FakeCloseWatcher.open.indexOf(this);
    if (index >= 0) {
      FakeCloseWatcher.open.splice(index, 1);
    }
  }
}

describe('GrowingGuide', () => {
  const value = signal<Guide | undefined>(undefined);
  const error = signal<Error | undefined>(undefined);
  const wide = signal(false);
  const reload = vi.fn();
  let closed: Promise<void>;

  const guide = () => document.querySelector<HTMLElement>('hortinis-growing-guide');
  const clean = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const all = (selector: string) =>
    Array.from(guide()?.querySelectorAll(selector) ?? [], (element) => clean(element));
  const settle = async () => {
    for (let turn = 0; turn < 5; turn++) {
      await TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };

  async function open(planting: EvidencePlanting = { crop }): Promise<void> {
    closed = TestBed.inject(GuideDialogs).open(planting);
    await vi.waitFor(() => expect(guide()).not.toBeNull());
    await settle();
  }

  beforeEach(() => {
    value.set(full);
    error.set(undefined);
    wide.set(false);
    reload.mockReset();
    vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        {
          provide: CatalogEvidenceService,
          useValue: {
            guide: () => ({
              value,
              error,
              status: signal('resolved'),
              hasValue: () => true,
              reload,
            }),
          },
        },
      ],
    });
    TestBed.inject(AppLanguage).select('en');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    FakeCloseWatcher.open.length = 0;
  });

  it('shows the sections with their counts, sources and the empty ones on a closing line', async () => {
    await open({ crop, variety });

    expect(clean(document.querySelector('#guide-name'))).toBe('Onion · Gold');
    expect(document.activeElement?.id).toBe('guide-name');
    expect(all('.release')).toEqual([
      'Catalog 2026.12 · Shown as written. Hortinis adds no advice.',
    ]);
    expect(all('.section > h3')).toEqual(['Care 2', 'Harvest and storage 1']);
    expect(all('.scope h4')).toEqual(['Crop · Onion', 'Crop · Onion']);
    expect(all('.note')).toEqual([
      '“Gold” is your own variety name. This guide is about the crop.',
    ]);
    expect(all('.end')).toEqual(['The catalog has nothing for this crop on: watering.']);
    expect(all('.source')).toHaveLength(3);
    expect(guide()?.querySelector('.source a')?.getAttribute('href')).toBe(
      'https://seeds.example/onion',
    );
    expect(all('.source')[0]).toContain('Curator accepted');
  });

  it('puts "Do not" above the written text and shows an unknown code as recorded', async () => {
    await open();

    const part = guide()!.querySelector('.part')!;
    expect(Array.from(part.children, (child) => clean(child))).toEqual([
      'Mulch',
      'Do not',
      'Never prune.',
    ]);
    expect(part.querySelector('.prohibited mat-icon')).not.toBeNull();
    expect(all('.title')[1]).toBe('new-code · Optional');
  });

  it('writes details in the app language and tags French-only ratings in English', async () => {
    await open();
    const details = () => all('[aria-labelledby="guide-harvest"] .part .details > div');

    expect(details()).toEqual([
      'Rating: Moyenne FR (French) (5)',
      'Sowing to harvest: about 8–10 weeks',
      'Temperature: −1 to 0 °C',
      'Height: 1 inch at least',
    ]);
    expect(guide()!.querySelector('.french')?.previousElementSibling?.getAttribute('lang')).toBe(
      'fr',
    );

    TestBed.inject(AppLanguage).select('fr');
    await settle();

    expect(details()).toEqual([
      'Note : Moyenne (5)',
      'Du semis à la récolte : environ 8–10 semaines',
      'Température : −1 à 0 °C',
      'Hauteur : 1 pouce au moins',
    ]);
    expect(all('.written')).toEqual(['Ne jamais tailler.', 'Se garde.']);
  });

  it('shows the description at the top, naming whose it is, with its source', async () => {
    value.set({
      ...full,
      description: {
        text: both('A bulb onion.', 'Un oignon.'),
        scope: 'crop',
        subjectId: 'onion',
        subjectNames: { en: 'Onion', fr: 'Oignon' },
        source: { label: 'seeds.example', url: 'https://seeds.example/onion' },
        reviewStatus: 'unreviewed',
      },
    });
    await open();

    expect(Array.from(guide()!.querySelector('.description')!.children, clean)).toEqual([
      'A bulb onion.',
      'Crop · Onion',
      'seeds.example (opens outside Hortinis) Not reviewed',
    ]);
    expect(guide()!.querySelector('.description')!.nextElementSibling?.className).toBe('section');

    value.set(full);
    await settle();
    expect(guide()!.querySelector('.description')).toBeNull();
  });

  it('shows a description without guidance, and says every section is empty', async () => {
    value.set({
      status: 'guide',
      release: '2026.12',
      description: {
        text: both('A bulb onion.'),
        scope: 'crop',
        subjectId: 'onion',
        subjectNames: { en: 'Onion', fr: 'Oignon' },
        source: { label: 'seeds.example' },
        reviewStatus: 'accepted',
      },
      sections: [],
      empty: ['care', 'watering'],
    });
    await open();

    expect(all('.description__text')).toEqual(['A bulb onion.']);
    expect(all('.description .source')).toEqual(['seeds.example Curator accepted']);
    expect(all('.end')).toEqual(['The catalog has nothing for this crop on: care, watering.']);
    expect(guide()!.querySelector('.message, .section, .jump')).toBeNull();
  });

  it('makes a place to avoid stand out, above its text', async () => {
    const site = section(
      'site',
      item('s1', {
        title: { kind: 'role', code: 'avoid' },
        text: both('Windy places.'),
      }),
    );
    value.set({ ...full, sections: [site] });
    await open();

    const [heading, written] = Array.from(guide()!.querySelector('.part')!.children);
    expect(heading?.className).toBe('prohibited');
    expect(clean(heading)).toBe('Avoid');
    expect(heading?.querySelector('mat-icon')).not.toBeNull();
    expect(clean(written)).toBe('Windy places.');
  });

  it('shows variety traits as label and value rows', async () => {
    const traits: GuideSection = {
      id: 'traits',
      scopes: [
        {
          scope: 'variety',
          subjectId: 'gold',
          subjectNames: { en: 'Gold', fr: 'Gold' },
          items: [
            {
              factId: 't1',
              groups: [],
              details: [],
              traits: [
                {
                  name: { kind: 'trait', code: 'count' },
                  part: { kind: 'part', code: 'clove' },
                  values: [
                    { kind: 'texts', texts: [both('Per bulb')] },
                    { kind: 'quantity', quantity: { minimum: 9, maximum: 16, unit: 'count' } },
                  ],
                  comparedWith: 'Fina',
                },
                {
                  name: { kind: 'trait', code: 'vigour' },
                  values: [{ kind: 'rating', text: 'Moyenne', score: 5, french: true }],
                  scale: { kind: 'rating', text: 'SEMAE scale', french: false },
                },
              ],
            },
          ],
        },
      ],
    };
    value.set({ ...full, sections: [traits] });
    await open();

    expect(all('.traits dt')).toEqual(['Count (clove)', 'Vigour']);
    expect(all('.traits dd')).toEqual([
      'Per bulb · 9–16 Compared with Fina',
      'Moyenne FR (French) (5) SEMAE scale',
    ]);
  });

  it('jumps to a section from the phone’s section list', async () => {
    await open();
    const jump = () => guide()!.querySelector<HTMLElement>('.jump')!;
    expect(clean(jump())).toBe('Care Section 1 of 2');
    expect(jump().getAttribute('aria-label')).toBe('Sections, now at Care');

    jump().click();
    await vi.waitFor(() =>
      expect(document.querySelectorAll('hortinis-guide-sections button')).toHaveLength(2),
    );
    document.querySelectorAll<HTMLElement>('hortinis-guide-sections button')[1]!.click();

    await vi.waitFor(() => expect(document.activeElement?.id).toBe('guide-harvest'));
    await settle();
    expect(clean(jump())).toBe('Harvest and storage Section 2 of 2');
  });

  it('has the section list beside the text on a larger screen, and no button', async () => {
    wide.set(true);
    await open();

    expect(all('nav button')).toEqual(['Care 2', 'Harvest and storage 1']);
    expect(guide()!.querySelector('.jump')).toBeNull();
    guide()!.querySelectorAll<HTMLElement>('nav button')[1]!.click();
    await settle();
    expect(document.activeElement?.id).toBe('guide-harvest');
    expect(clean(guide()!.querySelector('nav [aria-current]'))).toBe('Harvest and storage 1');
  });

  it.each([true, false])('has no section list for a single section (wide: %s)', async (isWide) => {
    wide.set(isWide);
    value.set({ status: 'guide', release: '1', sections: [care], empty: [] });
    await open();

    expect(guide()!.querySelector('.jump, nav')).toBeNull();
    expect(all('.end')).toEqual([]);
  });

  it.each<[Guide, string]>([
    [{ status: 'own-crop' }, '“Lemon thyme” is your own crop name'],
    [{ status: 'not-in-catalog', release: '2' }, 'Lemon thyme isn’t in the current catalog'],
    [{ status: 'no-guidance', release: '2' }, 'No guidance for Lemon thyme yet'],
    [{ status: 'no-catalog' }, 'No plant catalog is installed'],
  ])('explains %j', async (state, heading) => {
    value.set(state);
    await open({ crop: { source: 'own', name: 'Lemon thyme' } });

    expect(all('.message h3')).toEqual([heading]);
    expect(guide()!.querySelector('.jump, [role="alert"]')).toBeNull();
  });

  it('names the release a crop gone from the catalog was chosen from', async () => {
    value.set({ status: 'not-in-catalog', release: '2026.12' });
    await open();

    expect(all('.message p')[0]).toBe(
      'You chose it from catalog 2026.1. Nothing in your garden has changed.',
    );
    expect(all('.release')).toEqual(['Catalog 2026.12']);
  });

  it('says when only the variety is in the catalog', async () => {
    value.set({ ...full, note: 'missing-crop' });
    await open({ crop, variety });

    expect(all('.note')).toEqual([
      'Onion isn’t in the current catalog. This guide is about Gold only.',
    ]);
    expect(all('.section')).toHaveLength(2);
  });

  it('says it is opening the guide, and offers Try again after a failed read', async () => {
    value.set(undefined);
    await open();
    expect(all('[role="status"]')).toEqual(['Opening the guide…']);

    error.set(new Error('read failed'));
    await settle();
    expect(all('[role="alert"] h3')).toEqual(['The guide couldn’t be read']);
    guide()!.querySelector<HTMLElement>('[role="alert"] button')!.click();
    error.set(undefined);
    value.set(full);
    await settle();

    expect(reload).toHaveBeenCalledOnce();
    expect(document.activeElement?.id).toBe('guide-name');
    expect(all('.section')).toHaveLength(2);
  });

  it('closes the section list on Back before the guide', async () => {
    await open();
    guide()!.querySelector<HTMLElement>('.jump')!.click();
    await vi.waitFor(() =>
      expect(document.querySelector('hortinis-guide-sections')).not.toBeNull(),
    );

    FakeCloseWatcher.back();
    await vi.waitFor(() => expect(document.querySelector('hortinis-guide-sections')).toBeNull());
    await settle();
    expect(guide()).not.toBeNull();

    FakeCloseWatcher.back();
    await closed;
    await vi.waitFor(() => expect(guide()).toBeNull());
    expect(FakeCloseWatcher.open).toEqual([]);
  });

  it('opens and closes without CloseWatcher', async () => {
    vi.stubGlobal('CloseWatcher', undefined);
    await open();
    guide()!.querySelector<HTMLElement>('[aria-label="Back"]')!.click();

    await closed;
    expect(FakeCloseWatcher.open).toEqual([]);
  });
});
