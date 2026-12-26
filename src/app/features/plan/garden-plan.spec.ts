import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { GardenPlan, type PlanSpace, type ProjectMarker } from './garden-plan';

const space = (number: number, name: string, extra: Partial<PlanSpace> = {}): PlanSpace => ({
  id: `space-${number}` as HortinisUuid,
  name,
  number,
  growing: 0,
  ...extra,
});

const spaces: PlanSpace[] = [
  space(1, 'East bed', { rectangle: { x: 9.5, y: 0.5, width: 2, length: 7 }, growing: 4 }),
  space(2, 'Patio container', { rectangle: { x: 0.5, y: 6.6, width: 1.2, length: 0.8 } }),
  space(3, 'Herb spiral', { growing: 2 }),
  space(4, 'North bed', { rectangle: { x: 0.5, y: 0.5, width: 6, length: 1.2 }, growing: 2 }),
  space(5, 'West bed', { rectangle: { x: 0.5, y: 2.5, width: 4, length: 3 }, growing: 3 }),
];

describe('GardenPlan', () => {
  let fixture: ComponentFixture<GardenPlan>;
  const root = () => fixture.nativeElement as HTMLElement;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const shapes = () => Array.from(root().querySelectorAll<SVGGElement>('g.space'));
  const legend = () => Array.from(root().querySelectorAll('.legend li'), text);
  const shape = (id: string) => root().querySelector<SVGGElement>(`g[data-space="${id}"]`)!;

  async function render(inputs: Partial<Record<string, unknown>> = {}): Promise<void> {
    fixture = TestBed.createComponent(GardenPlan);
    fixture.componentRef.setInput('size', { width: 12, length: 8 });
    fixture.componentRef.setInput('spaces', spaces);
    fixture.componentRef.setInput('label', 'Plan: Home');
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
  }

  it('draws each drawn space with its walk number, its name when it fits and its name', async () => {
    await render();

    expect(root().querySelector('svg')?.getAttribute('aria-label')).toBe('Plan: Home');
    expect(shapes().map((g) => g.getAttribute('data-space'))).toEqual([
      'space-1',
      'space-2',
      'space-4',
      'space-5',
    ]);
    expect(shapes().map((g) => text(g.querySelector('.badge-text')))).toEqual(['1', '2', '4', '5']);
    // The 1.2 m container is too narrow for its name; North bed shows it.
    expect(text(shape('space-2').querySelector('.name'))).toBe('');
    expect(text(shape('space-4').querySelector('.name'))).toBe('North bed');
    expect(shapes().map((g) => g.getAttribute('aria-label'))).toEqual([
      'Space 1: East bed, 4 growing',
      'Space 2: Patio container, Empty',
      'Space 4: North bed, 2 growing',
      'Space 5: West bed, 3 growing',
    ]);
    expect(shapes().every((g) => g.getAttribute('role') === 'button')).toBe(true);
    expect(shape('space-2').classList).toContain('space--empty');
    expect(legend()).toEqual(['Growing now', 'Empty', 'Planned crop', 'Waiting']);
  });

  it('gives a tiny space a target of at least 48 px', async () => {
    await render();

    const target = shape('space-2').querySelector('.target')!;
    expect(Number(target.getAttribute('width'))).toBeGreaterThanOrEqual(48);
    expect(Number(target.getAttribute('height'))).toBeGreaterThanOrEqual(48);
    // A long, thin bed gets a taller target; a large one needs none.
    expect(Number(shape('space-4').querySelector('.target')!.getAttribute('height'))).toBe(48);
    expect(shape('space-5').querySelector('.target')).toBeNull();
  });

  it('chooses a space on a tap, Enter or Space', async () => {
    await render();
    const chosen: string[] = [];
    fixture.componentInstance.selectSpace.subscribe(({ name }) => chosen.push(name));

    shape('space-4').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    shape('space-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    shape('space-2').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

    expect(chosen).toEqual(['North bed', 'East bed', 'Patio container']);
  });

  it('shows growing counts on desktop and marks the selected space', async () => {
    await render({ detail: true, selectedId: 'space-4' });

    expect(text(shape('space-5').querySelector('.detail'))).toBe('3 growing');
    expect(shape('space-4').classList).toContain('space--selected');
    expect(shape('space-5').classList).not.toContain('space--selected');
  });

  it('says when no space is drawn, without a legend', async () => {
    await render({ spaces: [spaces[2]], emptyText: 'No space on the plan yet' });

    expect(shapes()).toEqual([]);
    expect(text(root().querySelector('.empty-text'))).toBe('No space on the plan yet');
    expect(root().querySelector('.legend')).toBeNull();
  });

  it('names spaces in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await render();

    expect(shape('space-1').getAttribute('aria-label')).toBe('Espace 1 : East bed, 4 en culture');
    expect(shape('space-2').getAttribute('aria-label')).toBe('Espace 2 : Patio container, Vide');
    expect(legend()).toEqual(['En culture', 'Vide', 'Culture prévue', 'En attente']);
  });

  it('keeps a long, narrow garden on screen', async () => {
    await render({ size: { width: 0.8, length: 25 }, spaces: [] });

    expect(Number(root().querySelector('svg')!.getAttribute('height'))).toBeLessThanOrEqual(564);
    // Narrower than the box, it is centred.
    const ground = root().querySelector('.ground')!;
    const x = Number(ground.getAttribute('x'));
    expect(x + Number(ground.getAttribute('width')) / 2).toBeCloseTo(160);
  });

  describe('project markers', () => {
    const marker = (
      projectId: string,
      spaceId: string,
      extra: Partial<ProjectMarker> = {},
    ): ProjectMarker => ({
      projectId: projectId as HortinisUuid,
      spaceId: spaceId as HortinisUuid,
      state: 'planned',
      label: projectId,
      sow: true,
      ...extra,
    });

    it('marks a point with a button that opens its project, dashed when waiting', async () => {
      await render({
        markers: [
          marker('Cucumber, Plant · 1–20 May', 'space-5', {
            point: { across: 0.3, down: 0.5 },
            sow: false,
          }),
          marker('Beetroot', 'space-5', {
            point: { across: 0.7, down: 0.5 },
            state: 'waiting',
          }),
        ],
      });
      let opened: string | undefined;
      fixture.componentInstance.openProject.subscribe((id) => (opened = id));

      const buttons = Array.from(root().querySelectorAll<SVGGElement>('g.marker-button'));
      expect(buttons.map((g) => g.getAttribute('aria-label'))).toEqual([
        'Cucumber, Plant · 1–20 May',
        'Beetroot',
      ]);
      expect(buttons.every((g) => g.getAttribute('role') === 'button')).toBe(true);
      expect(buttons[1]!.querySelector('.marker')!.classList).toContain('marker--waiting');
      buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(opened).toBe('Cucumber, Plant · 1–20 May');
    });

    it('marks a project without a point in its space corner, with a red ring when overdue', async () => {
      await render({ markers: [marker('Leek', 'space-1', { state: 'overdue' })] });

      const corner = root().querySelector('circle.marker--corner')!;
      expect(corner.getAttribute('aria-hidden')).toBe('true');
      expect(corner.classList).toContain('marker--overdue');
      expect(root().querySelector('g.marker-button')).toBeNull();
    });

    it('hides the markers of a space not on the plan, and of a space too small for a corner one', async () => {
      await render({
        markers: [
          marker('Basil', 'space-3', { point: { across: 0.5, down: 0.5 } }),
          marker('Chives', 'space-2'),
        ],
      });

      expect(root().querySelectorAll('.marker')).toHaveLength(0);
    });

    it('names the planned projects of a space', async () => {
      await render({ spaces: [{ ...spaces[0]!, planned: 2 }] });

      expect(shape('space-1').getAttribute('aria-label')).toBe(
        'Space 1: East bed, 4 growing, 2 planned',
      );
    });

    it('stops corner markers at a narrow space’s left edge and counts the rest', async () => {
      const bed = space(1, 'Bed', { rectangle: { x: 1, y: 0.5, width: 1, length: 0.6 } });
      await render({
        size: { width: 4, length: 2 },
        spaces: [bed],
        markers: Array.from({ length: 6 }, (_, index) => marker(`Crop ${index}`, 'space-1')),
      });

      const box = shape('space-1').querySelector('.shape')!;
      const left = Number(box.getAttribute('x'));
      const corners = Array.from(root().querySelectorAll('circle.marker--corner'));
      const more = root().querySelector('g.marker-more')!;
      expect(corners).toHaveLength(2);
      expect(more.getAttribute('aria-label')).toBe('4 more crop projects');
      expect(text(more)).toBe('+4');
      for (const circle of [...corners, more.querySelector('circle')!]) {
        expect(
          Number(circle.getAttribute('cx')) - Number(circle.getAttribute('r')),
        ).toBeGreaterThanOrEqual(left);
      }

      // A tap on them goes through to the space, which opens.
      for (const element of [corners[0]!, more]) {
        expect(getComputedStyle(element).pointerEvents).toBe('none');
      }

      TestBed.inject(AppLanguage).select('fr');
      await fixture.whenStable();
      expect(root().querySelector('g.marker-more')!.getAttribute('aria-label')).toBe(
        '4 autres projets de culture',
      );
    });

    describe('beside the badge, name and state line', () => {
      const number = (element: Element, name: string) => Number(element.getAttribute(name));

      /** Draws one space of a 12 × 8 m garden, 26.3 px per metre, with crop projects. */
      async function renderBed(
        name: string,
        width: number,
        length: number,
        projects: number | ProjectMarker['state'][],
        detail = false,
        growing = 0,
      ): Promise<void> {
        const states =
          typeof projects === 'number'
            ? Array.from({ length: projects }, () => 'planned' as const)
            : projects;
        await render({
          spaces: [space(1, name, { rectangle: { x: 0.5, y: 0.5, width, length }, growing })],
          markers: states.map((state, index) => marker(`Crop ${index}`, 'space-1', { state })),
          detail,
        });
      }

      const corners = () => Array.from(root().querySelectorAll('circle.marker--corner'));
      const more = () => root().querySelector('g.marker-more');
      const circles = () => [...corners(), ...root().querySelectorAll('g.marker-more circle')];

      /** The texts and badge a corner circle covers, at 6.72 px a character. */
      function covered(): string[] {
        const bed = shape('space-1');
        const badge = bed.querySelector('.badge')!;
        const boxes = [
          {
            what: 'badge',
            left: number(badge, 'cx') - number(badge, 'r'),
            right: number(badge, 'cx') + number(badge, 'r'),
            top: number(badge, 'cy') - number(badge, 'r'),
            bottom: number(badge, 'cy') + number(badge, 'r'),
          },
          ...Array.from(bed.querySelectorAll('.name, .detail'), (element) => ({
            what: text(element),
            left: number(element, 'x'),
            right: number(element, 'x') + text(element).length * 6.72,
            top: number(element, 'y') - 9,
            bottom: number(element, 'y') + 3,
          })),
        ];
        return boxes
          .filter(({ left, right, top, bottom }) =>
            circles().some((circle) => {
              const [x, y, r] = [number(circle, 'cx'), number(circle, 'cy'), number(circle, 'r')];
              return x + r > left && x - r < right && y + r > top && y - r < bottom;
            }),
          )
          .map(({ what }) => what);
      }

      it('keeps a low, wide space’s name clear and counts the rest', async () => {
        await renderBed('North bed', 6, 1.2, 5);

        expect(text(shape('space-1').querySelector('.name'))).toBe('North bed');
        expect(covered()).toEqual([]);
        expect(corners()).toHaveLength(2);
        expect(text(more())).toBe('+3');
      });

      it('shows every marker below the text of a tall space', async () => {
        await renderBed('West bed', 4, 3, 5);

        expect(covered()).toEqual([]);
        expect(corners()).toHaveLength(5);
        expect(more()).toBeNull();
        // They stay in the bottom corner, 4 px from its edges.
        const box = shape('space-1').querySelector('.shape')!;
        expect(number(corners()[0]!, 'cy')).toBeCloseTo(
          number(box, 'y') + number(box, 'height') - 12,
        );
        expect(number(corners()[0]!, 'cx')).toBeCloseTo(
          number(box, 'x') + number(box, 'width') - 12,
        );
      });

      it('moves up beside the badge when a name on the second line fills the bottom', async () => {
        await renderBed('North bed', 3, 1.8, 5);

        expect(text(shape('space-1').querySelector('.name'))).toBe('North bed');
        expect(covered()).toEqual([]);
        expect(corners()).toHaveLength(1);
        expect(text(more())).toBe('+4');
      });

      it('keeps a single circle in the corner of a space with no free room', async () => {
        await renderBed('North bed', 3.6, 1.2, 5);

        expect(text(shape('space-1').querySelector('.name'))).toBe('North bed');
        expect(corners()).toHaveLength(0);
        expect(circles()).toHaveLength(1);
        // It stands for every project, so it does not say "more".
        expect(text(more())).toBe('5');
        expect(more()!.getAttribute('aria-label')).toBe('5 planned');

        await renderBed('North bed', 3.6, 1.2, 1);

        expect(corners()).toHaveLength(1);
        expect(more()).toBeNull();
      });

      it('gives the count the most urgent state among the projects it stands for', async () => {
        const classes = () => Array.from(more()!.querySelector('circle')!.classList);

        await renderBed('North bed', 3.6, 1.2, ['planned', 'waiting', 'overdue']);
        expect(classes()).toEqual(['marker', 'marker--overdue']);

        await renderBed('North bed', 3.6, 1.2, ['planned', 'waiting']);
        expect(classes()).toEqual(['marker', 'marker--waiting']);

        // An overdue project with its own marker does not mark the rest.
        await renderBed('North bed', 6, 1.2, ['planned', 'overdue', 'planned', 'planned']);
        expect(corners()[1]!.classList).toContain('marker--overdue');
        expect(text(more())).toBe('+2');
        expect(classes()).toEqual(['marker']);
      });

      it('uses the badge row when more markers fit there than at the bottom', async () => {
        TestBed.inject(AppLanguage).select('fr');
        await renderBed('Bed 1', 4.1, 1.9, 2, true, 3);

        expect(text(shape('space-1').querySelector('.detail'))).toBe('3 en culture');
        expect(covered()).toEqual([]);
        expect(corners()).toHaveLength(2);
        expect(more()).toBeNull();
      });

      it('keeps the state line clear too', async () => {
        await renderBed('North bed', 4, 1.8, 5, true);

        expect(text(shape('space-1').querySelector('.detail'))).toBe('Empty');
        expect(covered()).toEqual([]);
        expect(corners()).toHaveLength(2);
        expect(text(more())).toBe('+3');
      });
    });
  });

  describe('picking a point', () => {
    const press = (type: string, x: number, y: number) =>
      root()
        .querySelector('svg')!
        .dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));

    it('picks on a tap, not when the press moves as a scroll does', async () => {
      await render({ picking: true, interactive: false });
      const picked: { x: number; y: number }[] = [];
      fixture.componentInstance.pick.subscribe((point) => picked.push(point));

      press('pointerdown', 100, 100);
      press('pointerup', 100, 160);
      expect(picked).toEqual([]);

      press('pointerdown', 100, 100);
      press('pointerup', 102, 101);
      expect(picked).toHaveLength(1);
    });
  });

  afterEach(() => {
    TestBed.inject(AppLanguage).select('en');
  });
});
