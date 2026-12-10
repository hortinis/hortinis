import { ApplicationRef } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CatalogEvidence, type EvidenceItem, type Suggestion } from '../suggestion';
import { SuggestionView } from './suggestion-view';

const today = '2026-06-16' as LocalDate;
const plantingId = '0190a6b0-0000-7000-8000-000000000001' as HortinisUuid;

function suggestion(variety = true): Suggestion {
  return {
    id: 'watering-1',
    gardenId: '0190a6b0-0000-7000-8000-000000000002' as HortinisUuid,
    plantingId,
    check: 'watering',
    episode: 1,
    observedOn: today,
    firstObservedOn: '2026-06-13' as LocalDate,
    dryChecks: 2,
    state: { kind: 'open' },
    target: {
      kind: 'planting',
      plantingId,
      spaceId: '0190a6b0-0000-7000-8000-000000000003' as HortinisUuid,
      spaceName: 'East bed',
      crop: {
        source: 'catalog',
        subjectId: 'carrot',
        release: 'r1',
        names: { en: 'Carrot', fr: 'Carotte' },
      },
      ...(variety
        ? {
            variety: {
              source: 'catalog',
              subjectId: 'touchon',
              release: 'r1',
              names: { en: 'Touchon', fr: 'Touchon' },
            },
          }
        : {}),
    },
  } as Suggestion;
}

function item(
  scope: EvidenceItem['scope'],
  guidance: EvidenceItem['steps'][number]['guidance'],
): EvidenceItem {
  return {
    scope,
    subjectId: scope === 'variety' ? 'touchon' : 'carrot',
    subjectNames:
      scope === 'variety'
        ? { en: 'Touchon', fr: 'Touchon' }
        : { en: 'Cultivated carrot', fr: 'Carotte cultivée' },
    factId: `fact-${scope}`,
    predicate: 'watering_guidance',
    steps: [
      {
        role: 'irrigation',
        guidance,
        stage: 'sowing to emergence',
        allOfConditions: [],
        anyOfConditions: [],
        amounts: [],
      },
    ],
    setting: { en: 'outdoor soil culture', fr: 'culture en pleine terre' },
    context: {},
    qualifications: ['No locally calibrated dose.'],
    source: { label: 'biaugerme.com', url: 'https://www.biaugerme.com/carotte' },
    reviewStatus: 'accepted',
    release: '2026.12.1-internal',
  };
}

describe('SuggestionView', () => {
  let fixture: ComponentFixture<SuggestionView>;
  const host = () => fixture.nativeElement as HTMLElement;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const blocks = () => Array.from(host().querySelectorAll('.ev'), text);
  const button = (name: string) =>
    Array.from(host().querySelectorAll<HTMLButtonElement>('button')).find((element) =>
      text(element).includes(name),
    )!;
  /** The icon a button shows, `namespace:name`, or `null` without one. */
  const iconOf = (element: Element) => {
    const icon = element.querySelector('mat-icon');
    const name = icon?.getAttribute('data-mat-icon-name');
    return icon && name ? `${icon.getAttribute('data-mat-icon-namespace')}:${name}` : null;
  };

  async function render(inputs: Partial<Record<string, unknown>>): Promise<void> {
    fixture = TestBed.createComponent(SuggestionView);
    for (const [name, value] of Object.entries({ suggestion: suggestion(), ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    await TestBed.inject(ApplicationRef).whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [{ provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 10)) }],
    });
    TestBed.inject(AppLanguage).select('en');
  });

  it('keeps the observation, variety guidance and crop guidance apart', async () => {
    const evidence: CatalogEvidence = {
      status: 'evidence',
      release: '2026.12.1-internal',
      items: [
        item('variety', 'Keep the seedbed moist until emergence.'),
        item('crop', { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' }),
      ],
    };
    await render({ evidence, saved: today });

    expect(text(host().querySelector('h2'))).toBe('Water Carrot');
    expect(text(host().querySelector('.saved'))).toBe('Saved: soil near the roots dry, today.');
    expect(text(host().querySelector('.context'))).toBe('Carrot · Touchon · East bed');
    const [observation, variety, crop] = Array.from(host().querySelectorAll('.ev'));
    expect(blocks()).toHaveLength(3);
    expect(text(observation?.querySelector('.ev__head'))).toBe('Your observation');
    expect(text(observation?.querySelector('.ev__say'))).toBe('Soil near the roots: Dry');
    expect(Array.from(observation?.querySelectorAll('.ev__meta') ?? [], text)).toEqual([
      'Today, 16 June · Carrot · Touchon',
      'Latest of 2 dry checks since 13 June',
    ]);
    expect(text(variety?.querySelector('.ev__head'))).toBe('Variety guidance · Touchon');
    expect(text(variety?.querySelector('.ev__say'))).toBe(
      '“Keep the seedbed moist until emergence.”',
    );
    expect(Array.from(variety?.querySelectorAll('.quals > div') ?? [], text)).toEqual([
      'Stage:sowing to emergence',
      'Setting:outdoor soil culture',
      'Qualification:No locally calibrated dose.',
    ]);
    expect(text(variety?.querySelector('.source'))).toBe(
      'biaugerme.com (opens outside Hortinis) Curator accepted Catalog 2026.12.1-internal',
    );
    expect(text(crop?.querySelector('.ev__head'))).toBe('Crop guidance · Cultivated carrot');
    expect(text(crop?.querySelector('.ev__say'))).toBe('“Keep moisture steady.”');
    const link = host().querySelector<HTMLAnchorElement>('.ev--variety a')!;
    expect(link.href).toBe('https://www.biaugerme.com/carotte');
    expect(link.target).toBe('_blank');
  });

  it('names a missing variety guidance when crop guidance exists', async () => {
    await render({
      evidence: {
        status: 'evidence',
        release: 'r1',
        items: [item('crop', 'Keep moisture steady.')],
      },
    });

    expect(text(host().querySelector('.missing'))).toBe('No Touchon guidance.');
    expect(host().querySelectorAll('.ev--variety')).toHaveLength(0);
    expect(host().querySelectorAll('.ev--crop')).toHaveLength(1);
  });

  it.each([
    [
      { status: 'no-guidance', release: 'r1' },
      'No watering guidance for Carrot in the installed catalog.',
    ],
    [{ status: 'no-catalog' }, 'No plant catalog is installed, so there is no guidance to show.'],
  ] as const)('rests on the observation alone without guidance: %o', async (evidence, line) => {
    await render({ evidence });

    expect(text(host().querySelector('.ev--none'))).toBe(line);
    expect(text(host().querySelector('.rests'))).toBe(
      'This suggestion rests on your observation alone.',
    );
  });

  it('says a crop named by the gardener has no catalog guidance', async () => {
    const own = suggestion(false);
    own.target.crop = { source: 'own', name: 'Lemon thyme' };
    await render({ suggestion: own, evidence: { status: 'own-crop' } });

    expect(text(host().querySelector('.ev--none'))).toBe(
      '“Lemon thyme” is your own crop name, so the catalog has no guidance for it.',
    );
  });

  it('keeps the observation and the responses when the catalog cannot be read', async () => {
    await render({ evidenceFailed: true });

    expect(text(host().querySelector('.ev--error'))).toBe(
      'Could not read the catalog guidance. Your observation still stands and you can respond.',
    );
    expect(text(host().querySelector('.ev--observation'))).toContain('Soil near the roots: Dry');
    expect(button('Record watering').disabled).toBe(false);
  });

  it('shows the reading state while the catalog is read', async () => {
    await render({});

    expect(text(host().querySelector('.loading'))).toBe('Reading the catalog guidance…');
  });

  it('shows text recorded in one language as recorded, and pairs in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await render({
      evidence: {
        status: 'evidence',
        release: 'r1',
        items: [
          item('variety', 'Keep the seedbed moist until emergence.'),
          item('crop', { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' }),
        ],
      },
    });

    expect(text(host().querySelector('h2'))).toBe('Arroser : Carotte');
    expect(text(host().querySelector('.ev--variety .ev__say'))).toBe(
      '« Keep the seedbed moist until emergence. »',
    );
    const crop = host().querySelector('.ev--crop .ev__say')!;
    expect(text(crop)).toBe('« Gardez une humidité régulière. »');
    expect(crop.getAttribute('lang')).toBe('fr');
    expect(text(host().querySelector('.ev--crop .ev__head'))).toBe(
      'Conseil sur la culture · Carotte cultivée',
    );
    expect(button('Noter l’arrosage')).toBeDefined();
    expect(button('Ajouter aux tâches')).toBeDefined();
  });

  it('emits each response, and waits while one is written', async () => {
    await render({ evidence: { status: 'no-catalog' } });
    const responses: string[] = [];
    fixture.componentInstance.respond.subscribe((response) => responses.push(response));

    for (const name of [
      'Record watering',
      'Add to tasks',
      'Remind me later',
      'Doesn’t apply here',
    ]) {
      button(name).click();
    }
    expect(responses).toEqual(['record', 'accept', 'remind', 'dismiss']);

    fixture.componentRef.setInput('busy', 'accept');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(text(button('Adding…'))).toBe('Adding…');
    expect(
      Array.from(host().querySelectorAll('.response'), (b) => b.getAttribute('aria-disabled')),
    ).toEqual(['true', 'true', 'true', 'true']);
    button('Record watering').click();
    expect(responses).toHaveLength(4);
  });

  it('offers a retry after a failed write, and only Close once the planting is gone', async () => {
    await render({
      evidence: { status: 'no-catalog' },
      failed: 'accept',
      alert: 'answerSaveFailed',
    });

    expect(text(host().querySelector('[role="alert"]'))).toBe(
      'Could not save your answer. Nothing was changed.',
    );
    expect(button('Add to tasks').querySelector('mat-icon')?.getAttribute('svgIcon')).toBe(
      'hortinis:retry',
    );

    await render({ suggestion: undefined });
    expect(text(host().querySelector('[role="alert"]'))).toBe(
      'This planting is no longer available, so the suggestion is closed.',
    );
    expect(Array.from(host().querySelectorAll('button'), text)).toEqual(['', 'Close']);
  });

  it('shows the limits of catalog guidance as recorded: conditions, amounts and context', async () => {
    const limited: EvidenceItem = {
      ...item('crop', {
        en: 'Apply the reported water depth.',
        fr: 'Apportez la hauteur d’eau indiquée.',
      }),
      applicability: { en: 'New plantings', fr: 'Nouvelles plantations' },
      steps: [
        {
          role: 'irrigation',
          guidance: {
            en: 'Apply the reported water depth.',
            fr: 'Apportez la hauteur d’eau indiquée.',
          },
          allOfConditions: [
            { en: 'Light-textured soil', fr: 'Sol de texture légère' },
            { en: 'Dry spell', fr: 'Période sèche' },
          ],
          anyOfConditions: [],
          observationTrigger: 'Container compost can dry quickly',
          amounts: [
            { dimension: 'depth-over-area', unit: '[in_i]', qualifier: 'approximate', value: 1 },
            { dimension: 'depth-over-area', unit: 'mm', qualifier: 'approximate', value: 25 },
          ],
          amountTiming: { kind: 'per-reported-interval', period: { unit: 'wk', value: 1 } },
          waterAccounting: 'irrigation-only',
        },
        {
          role: 'irrigation',
          guidance: 'Water regularly.',
          allOfConditions: [],
          anyOfConditions: [],
          amounts: [],
          interval: { kind: 'every', unit: 'd', minimum: 10, maximum: 14 },
        },
      ],
      context: {
        growingSystem: 'outdoor',
        soilOrContainer: 'in_ground',
        productionSetting: 'commercial-field',
      },
    };
    await render({ evidence: { status: 'evidence', release: 'r1', items: [limited] } });

    const lines = () => Array.from(host().querySelectorAll('.ev--crop .quals > div'), text);
    expect(lines()).toEqual([
      'Applies to:New plantings',
      'When:Light-textured soil · Dry spell',
      'Trigger:Container compost can dry quickly',
      'Amount:about 1 in · about 25 mm per week (irrigation only)',
      'How often:every 10–14 days',
      'Setting:outdoor soil culture',
      'Source context:Outdoors · In the ground · Commercial field',
      'Qualification:No locally calibrated dose.',
    ]);

    TestBed.inject(AppLanguage).select('fr');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(lines()).toEqual([
      'S’applique à :Nouvelles plantations',
      'Quand :Sol de texture légère · Période sèche',
      'Déclencheur :Container compost can dry quickly',
      'Quantité :environ 1 po · environ 25 mm par semaine (irrigation seule)',
      'Fréquence :tous les 10–14 jours',
      'Contexte de la source :culture en pleine terre',
      'Conditions de culture :En plein air · En pleine terre · Culture commerciale',
      'Réserve :No locally calibrated dose.',
    ]);
  });

  describe('sowing checks', () => {
    const icon = (name: string) => iconOf(button(name));
    const germination: EvidenceItem = {
      ...item('crop', ''),
      factId: 'carrot-germination',
      predicate: 'germination_profile',
      steps: [],
      qualifications: [],
      setting: undefined as never,
      source: { label: 'GROW Edible Plant Database' },
      germination: { minimum: 4, maximum: 4, temperature: { optimum: 26 } },
    };
    delete (germination as Partial<EvidenceItem>).setting;
    const radishHarvest: EvidenceItem = {
      ...germination,
      factId: 'radish-harvest',
      predicate: 'harvest_guidance',
      guidance: 'Harvest at least 4 weeks after germination.',
      harvestTimes: [{ start: 'germination', unit: 'wk', minimum: 4 }],
      source: { label: 'rhs.org.uk', url: 'https://www.rhs.org.uk/radish' },
    };
    delete (radishHarvest as Partial<EvidenceItem>).germination;

    function sowing(check: 'emergence' | 'harvest'): Suggestion {
      const base = suggestion();
      return {
        id: `g:p:${check}:1`,
        gardenId: base.gardenId,
        plantingId,
        check,
        episode: 1,
        state: { kind: 'open' },
        target: base.target,
        ...(check === 'emergence'
          ? {
              dueOn: '2026-06-14' as LocalDate,
              record: { start: 'sown', date: '2026-06-10' as LocalDate },
              timing: {
                factId: 'carrot-germination',
                scope: 'crop',
                from: 'sown',
                startOn: '2026-06-10' as LocalDate,
                amount: 4,
                unit: 'd',
              },
            }
          : {
              dueOn: '2026-06-10' as LocalDate,
              record: {
                start: 'sown',
                date: '2026-05-08' as LocalDate,
                cameUpOn: '2026-05-13' as LocalDate,
              },
              timing: {
                factId: 'radish-harvest',
                scope: 'crop',
                from: 'came-up',
                startOn: '2026-05-13' as LocalDate,
                amount: 4,
                unit: 'wk',
              },
            }),
      } as Suggestion;
    }

    it('asks whether it came up, with the record, the germination time and its count', async () => {
      await render({
        suggestion: sowing('emergence'),
        evidence: { status: 'evidence', release: '2026.12.1-internal', items: [germination] },
      });
      const responses: string[] = [];
      fixture.componentInstance.respond.subscribe((response) => responses.push(response));

      expect(text(host().querySelector('h2'))).toBe('Has Carrot come up?');
      const [record, crop] = Array.from(host().querySelectorAll('.ev'));
      expect(text(record?.querySelector('.ev__head'))).toBe('Your record');
      expect(text(record?.querySelector('.ev__say'))).toBe('Sown 10 June');
      expect(text(record?.querySelector('.ev__meta'))).toBe('Carrot · Touchon');
      expect(text(host().querySelector('.missing'))).toBe('No Touchon guidance.');
      expect(text(crop?.querySelector('.ev__say'))).toBe('Germination: 4 days at 26 °C');
      expect(text(crop?.querySelector('.ev__due'))).toBe('Due 14 June: sown 10 June + 4 days.');
      expect(text(crop?.querySelector('.source'))).toBe(
        'GROW Edible Plant Database Curator accepted Catalog 2026.12.1-internal',
      );
      expect(host().querySelector('#other-heading')).toBeNull();
      // The phone footer shows its answers without icons, as designed.
      expect(Array.from(host().querySelectorAll('.sheet__foot .response'), text)).toEqual([
        'Came up',
        'Not yet',
        'Nothing came up',
      ]);
      expect(icon('Came up')).toBeNull();

      for (const name of ['Came up', 'Not yet', 'Nothing came up']) {
        button(name).click();
      }
      expect(responses).toEqual(['came-up', 'not-yet', 'nothing']);
    });

    it('asks whether it is ready to harvest, counted from the day it came up', async () => {
      await render({
        suggestion: sowing('harvest'),
        evidence: { status: 'evidence', release: '2026.12.1-internal', items: [radishHarvest] },
        layout: 'panel',
      });
      const responses: string[] = [];
      fixture.componentInstance.respond.subscribe((response) => responses.push(response));

      expect(text(host().querySelector('h2'))).toBe('Is Carrot ready to harvest?');
      const [record, crop] = Array.from(host().querySelectorAll('.ev'));
      expect(text(record?.querySelector('.ev__say'))).toBe('Came up 13 May');
      expect(text(record?.querySelector('.ev__meta'))).toBe('Sown 8 May · Carrot · Touchon');
      expect(text(crop?.querySelector('.ev__say'))).toBe(
        '“Harvest at least 4 weeks after germination.”',
      );
      expect(text(crop?.querySelector('.ev__due'))).toBe('Due 10 June: came up 13 May + 4 weeks.');
      expect(Array.from(host().querySelectorAll('.response'), text)).toEqual([
        'Yes, record harvest',
        'Not yet',
      ]);
      expect(icon('Yes, record harvest')).toBe('hortinis:harvest');
      expect(icon('Not yet')).toBeNull();

      button('Yes, record harvest').click();
      button('Not yet').click();
      expect(responses).toEqual(['harvest', 'not-yet']);
    });

    it('shows a conditioned time as written, and the check in French', async () => {
      const conditioned: EvidenceItem = {
        ...radishHarvest,
        harvestTimes: [
          { start: 'germination', unit: 'wk', minimum: 4 },
          {
            start: 'sowing',
            unit: 'wk',
            minimum: 3,
            condition: { en: 'Early sowings', fr: 'Semis précoces' },
          },
        ],
      };
      await render({
        suggestion: sowing('emergence'),
        evidence: { status: 'evidence', release: 'r1', items: [germination, conditioned] },
      });
      TestBed.inject(AppLanguage).select('fr');
      await TestBed.inject(ApplicationRef).whenStable();

      expect(text(host().querySelector('h2'))).toBe('Carotte : levée visible ?');
      expect(text(host().querySelector('.ev__head'))).toBe('Votre relevé');
      expect(text(host().querySelector('.ev--crop .ev__say'))).toBe(
        'Germination : 4 jours à 26 °C',
      );
      expect(text(host().querySelector('.ev--crop .ev__due'))).toBe(
        'Prévu le 14 juin : semis du 10 juin + 4 jours.',
      );
      expect(Array.from(host().querySelectorAll('.ev--crop .quals > div'), text)).toContain(
        'Quand :Semis précoces',
      );
      expect(Array.from(host().querySelectorAll('.sheet__foot .response'), text)).toEqual([
        'Levée',
        'Pas encore',
        'Rien n’a levé',
      ]);
    });
  });

  it.each<['phone' | 'wide' | 'panel', (string | null)[]]>([
    ['phone', [null, null]],
    ['wide', ['hortinis:water', 'hortinis:plus']],
    ['panel', ['hortinis:water', 'hortinis:plus']],
  ])('gives the main watering responses their icons in the %s layout', async (layout, icons) => {
    await render({ evidence: { status: 'no-catalog' }, layout });

    expect(['Record watering', 'Add to tasks'].map((name) => iconOf(button(name)))).toEqual(icons);
  });

  it('reads each amount with its own qualifier and dimension', async () => {
    const mixed: EvidenceItem = {
      ...item('crop', 'Water the plants.'),
      steps: [
        {
          role: 'irrigation',
          guidance: 'Water the plants.',
          allOfConditions: [],
          anyOfConditions: [],
          amounts: [
            { dimension: 'depth-over-area', unit: 'mm', qualifier: 'approximate', value: 25 },
            { dimension: 'volume-per-plant', unit: 'L', qualifier: 'stated', value: 2 },
          ],
        },
      ],
    };
    await render({ evidence: { status: 'evidence', release: 'r1', items: [mixed] } });

    const amount = Array.from(host().querySelectorAll('.ev--crop .quals > div'), text).find(
      (line) => line.startsWith('Amount:'),
    );
    expect(amount).toBe('Amount:about 25 mm · 2 L per plant');
  });
});
