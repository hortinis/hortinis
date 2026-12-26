import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import {
  type CatalogSpacing,
  type CatalogYield,
  type EstimateBasis,
  type ProjectGoal,
} from '../crop-project';
import { ProjectEstimate } from './project-estimate';

const origin = {
  context: {},
  subjectId: 'carrot',
  subjectNames: { en: 'Cultivated carrot', fr: 'Carotte cultivée' },
  reviewStatus: 'accepted',
  source: { label: 'example.org', url: 'https://example.org/carrot' },
  release: '1.0.0',
} as const;

const used: CatalogYield = {
  ...origin,
  context: { soilOrContainer: 'in_ground' },
  factId: 'yield',
  scope: 'crop',
  minimum: 5,
  maximum: 8,
  harvestedPart: { en: 'root', fr: 'racine' },
  massBasis: 'total-fresh-before-grading',
  timeBasis: 'production-year',
  places: [{ en: 'Metropolitan France', fr: 'France métropolitaine' }],
  notes: [{ en: 'Growing system: open field', fr: 'Système de culture : plein champ' }],
  usable: true,
};

const spacing: CatalogSpacing = {
  ...origin,
  source: { label: 'example.com', url: 'https://example.com/spacing' },
  factId: 'spacing',
  id: 'spacing/0/0',
  scope: 'broader-crop',
  withinRow: { minimum: 5, maximum: 7.5 },
  betweenRows: { minimum: 15, maximum: 30 },
  action: 'direct-sow',
  material: 'seed',
  layout: 'rows',
  setting: 'greenhouse',
  applicability: [{ en: 'Winter type', fr: 'Type d’hiver' }],
  conditions: [],
  qualifications: [],
};

const full: EstimateBasis = {
  spacing: { source: 'catalog', spacing },
  yield: { kind: 'used', yield: used },
  release: '1.0.0',
};

describe('ProjectEstimate', () => {
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/⁠/g, '').replace(/\s+/g, ' ').trim() ?? '';

  async function render(
    goal: ProjectGoal | { kind: 'count'; amount: number },
    evidence: EstimateBasis,
  ): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ProjectEstimate);
    fixture.componentRef.setInput('goal', goal);
    fixture.componentRef.setInput('evidence', evidence);
    fixture.componentRef.setInput('sow', true);
    fixture.componentRef.setInput('cropName', 'Carrot');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.body')).toBeNull();
    root.querySelector('button')!.click();
    await fixture.whenStable();
    return root;
  }

  const steps = (root: HTMLElement) => Array.from(root.querySelectorAll('.step'), text);
  const missing = (root: HTMLElement) => Array.from(root.querySelectorAll('.missing'), text);

  beforeEach(() => TestBed.configureTestingModule({ imports: [MatIconTestingModule] }));
  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('shows the arithmetic of a harvest and where its values come from', async () => {
    const root = await render({ kind: 'harvest', kilograms: 10 }, full);

    expect(steps(root)).toEqual([
      'Area: 10 kg ÷ 5–8 kg/m² = 1.3–2 m²',
      'Plants: 1.3–2 m² × 44–133 plants/m² = 56–267',
    ]);
    const body = text(root.querySelector('.body'));
    for (const part of [
      'Plants left growing, not seeds to sow.',
      '5–8 kg per m²',
      'Root, total fresh weight before grading',
      'For one production year',
      'Metropolitan France',
      'Growing context: In the ground',
      'Growing system: open field',
      '5–7.5 cm apart, rows 15–30 cm',
      'Greenhouse',
      'Applies to: Winter type',
      'Yield and spacing come from different sources',
    ]) {
      expect(body).toContain(part);
    }
    expect(Array.from(root.querySelectorAll('.scope'), text)).toEqual([
      'Crop · Cultivated carrot',
      'Broader crop · Cultivated carrot',
    ]);
    expect(text(root.querySelector('.source'))).toContain('Curator accepted Catalog 1.0.0');
    expect(missing(root)).toEqual([]);
  });

  it('estimates plants and a harvest from an area, in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    const root = await render(
      { kind: 'area', squareMetres: 2.5 },
      { ...full, spacing: { source: 'own', withinRow: 10, betweenRows: 20 } },
    );
    expect(steps(root)).toEqual([
      'Plants : 2,5 m² × 50 plants/m² = 125',
      'Récolte : 2,5 m² × 5–8 kg/m² = 12,5–20 kg',
    ]);
    expect(text(root)).toContain('Votre propre espacement');
    expect(text(root)).toContain('Racine, poids frais total avant tri');
  });

  it.each([
    [
      'en',
      'sown',
      'The catalog’s default spacing when sown',
      'The source does not state how the yield was weighed.',
    ],
    [
      'fr',
      'planted',
      'Espacement par défaut du catalogue pour une plantation',
      'La source ne précise pas comment la récolte a été pesée.',
    ],
  ] as const)(
    'marks the default spacing and a yield with no stated weighing, in %s',
    async (language, method, marked, weighed) => {
      TestBed.inject(AppLanguage).select(language);
      const root = await render(
        { kind: 'area', squareMetres: 2 },
        {
          spacing: {
            source: 'default',
            spacing: {
              ...origin,
              context: { growingSystem: 'outdoor' },
              factId: 'default',
              scope: 'broader-crop',
              method,
              withinRow: { minimum: 5, maximum: 5 },
              betweenRows: { minimum: 30, maximum: 30 },
            },
          },
          yield: { kind: 'used', yield: { ...used, massBasis: 'not-stated' } },
        },
      );
      const body = text(root.querySelector('.body'));
      expect(body).toContain(marked);
      expect(body).toContain(weighed);
      expect(body).not.toMatch(/before grading|avant tri/);
      expect(steps(root)[0]).toContain('= 133');
      expect(root.querySelectorAll('.scope')).toHaveLength(2);
      expect(root.querySelectorAll('.source__link')).toHaveLength(2);
    },
  );

  it('never shows 0 for a small estimate', async () => {
    const plants = async (squareMetres: number, withinRow: number, betweenRows: number) => {
      const root = await render(
        { kind: 'area', squareMetres },
        {
          spacing: { source: 'own', withinRow, betweenRows },
          yield: { kind: 'missing', reason: 'no-yield' },
        },
      );
      return text(root.querySelector('.step b'));
    };
    expect(await plants(0.3, 100, 100)).toBe('0.3');
    expect(await plants(0.5, 100, 100)).toBe('1');

    // 0.3 to 1.2 plants, and 0.003 to 0.03 kg.
    const root = await render(
      { kind: 'area', squareMetres: 0.3 },
      {
        spacing: {
          source: 'catalog',
          spacing: {
            ...spacing,
            withinRow: { minimum: 50, maximum: 100 },
            betweenRows: { minimum: 50, maximum: 100 },
          },
        },
        yield: { kind: 'used', yield: { ...used, minimum: 0.01, maximum: 0.1 } },
      },
    );
    expect(Array.from(root.querySelectorAll('.step b'), text)).toEqual(['0.3–1', '0.003–0.03 kg']);

    TestBed.inject(AppLanguage).select('fr');
    expect(await plants(0.3, 100, 100)).toBe('0,3');
  });

  it.each([
    ['no-yield', 'No yield in the catalog for Carrot, so part of this is not estimated.'],
    [
      'yield-not-used',
      'The catalog’s harvest figure comes from a growth chamber or soilless culture, so it isn’t used.',
    ],
    ['several-yields', 'The catalog has several yields for Carrot, so none is used.'],
    ['own-crop', '“Carrot” is your own name, so the catalog has no yield or spacing for it.'],
    ['no-catalog', 'No plant catalog was installed, so there was no yield to estimate from.'],
  ] as const)('says why there is no figure: %s', async (reason, expected) => {
    const root = await render(
      { kind: 'harvest', kilograms: 10 },
      { yield: { kind: 'missing', reason } },
    );
    expect(steps(root)).toEqual([]);
    expect(missing(root)).toEqual([
      expected,
      'No spacing was chosen, so the number of plants is not estimated.',
    ]);
  });

  it('explains an area from seeds, counting each as a plant', async () => {
    const root = await render({ kind: 'count', amount: 60 }, full);

    expect(steps(root)).toEqual([
      'Area: 60 seeds ÷ 44–133 plants/m² = 0.4–1.4 m²',
      'Harvest: 0.4–1.4 m² × 5–8 kg/m² = 2.3–10.8 kg',
    ]);
    expect(text(root.querySelector('.body'))).toContain(
      'This counts every seed as one full-grown plant.',
    );

    const none = await render({ kind: 'count', amount: 60 }, { yield: full.yield });
    expect(missing(none)).toEqual(['No spacing was chosen, so the area is not estimated.']);
  });

  it('names two sources only when the yield and a catalog spacing have different ones', async () => {
    const note = async (evidence: EstimateBasis) =>
      text((await render({ kind: 'harvest', kilograms: 10 }, evidence)).querySelector('.mixed'));
    const other = 'The yield comes from its own growing conditions.';

    await expect(note(full)).resolves.toContain('come from different sources');
    await expect(
      note({ ...full, spacing: { source: 'own', withinRow: 5, betweenRows: 20 } }),
    ).resolves.toContain(other);
    await expect(
      note({
        ...full,
        spacing: { source: 'catalog', spacing: { ...spacing, source: origin.source } },
      }),
    ).resolves.toContain(other);
    await expect(note({ yield: full.yield })).resolves.toContain(other);
    await expect(note({ ...full, yield: { kind: 'missing', reason: 'no-yield' } })).resolves.toBe(
      '',
    );
  });
});
