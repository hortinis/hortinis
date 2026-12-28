import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type SpaceSun } from '../space';
import { SunField } from './sun-field';

describe('SunField', () => {
  let fixture: ComponentFixture<SunField>;
  let changes: (SpaceSun | undefined)[];

  const page = () => fixture.nativeElement as HTMLElement;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const group = () => page().querySelector<HTMLElement>('[role="radiogroup"]')!;
  const radios = () => Array.from(page().querySelectorAll<HTMLElement>('[role="radio"]'));
  const checked = () =>
    radios()
      .filter((radio) => radio.ariaChecked === 'true')
      .map(text);
  const clear = () => page().querySelector<HTMLButtonElement>('.head button');

  async function render(sun?: SpaceSun): Promise<void> {
    fixture = TestBed.createComponent(SunField);
    document.body.append(page());
    fixture.componentRef.setInput('space', 'West bed');
    fixture.componentRef.setInput('sun', sun);
    changes = [];
    fixture.componentInstance.sunChange.subscribe((value) => changes.push(value));
    await fixture.whenStable();
  }

  beforeEach(() => TestBed.configureTestingModule({ imports: [MatIconTestingModule] }));
  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('names its group after the space and says when the sun is not known', async () => {
    await render();

    expect(text(page().querySelector('h3'))).toBe('Sun (optional)');
    expect(group().getAttribute('aria-label')).toBe('Sun: West bed');
    expect(radios().map(text)).toEqual(['Full sun', 'Partial shade', 'Shade']);
    expect(checked()).toEqual([]);
    expect(text(page().querySelector('.unknown'))).toBe('Not known');
    expect(clear()).toBeNull();
  });

  it('chooses with a tap and with the arrow keys, marked by more than colour', async () => {
    await render();

    radios()[0]!.click();
    await fixture.whenStable();
    expect(checked()).toEqual(['Full sun']);
    expect(page().querySelectorAll('.tick')).toHaveLength(1);

    radios()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }),
    );
    await fixture.whenStable();
    expect(checked()).toEqual(['Partial shade']);
    expect(changes).toEqual(['full-sun', 'partial-shade']);
  });

  it('clears the sun and moves focus to the first choice', async () => {
    await render('shade');
    expect(clear()!.ariaLabel).toBe('Clear the sun: West bed');

    clear()!.click();
    await fixture.whenStable();

    expect(changes).toEqual([undefined]);
    expect(checked()).toEqual([]);
    expect(clear()).toBeNull();
    expect(document.activeElement).toBe(radios()[0]);
  });

  it('shows the saved sun again after each failed save', async () => {
    await render('shade');

    for (const failures of [1, 2]) {
      radios()[0]!.click();
      await fixture.whenStable();
      expect(checked()).toEqual(['Full sun']);
      fixture.componentRef.setInput('failures', failures);
      await fixture.whenStable();
      expect(checked()).toEqual(['Shade']);
      expect(text(page().querySelector('[role="alert"]'))).toBe(
        'Could not save the sun. Try again.',
      );
    }
  });

  it('does not carry an unsaved choice over to another space', async () => {
    await render('shade');
    radios()[0]!.click();
    await fixture.whenStable();
    fixture.componentRef.setInput('space', 'East bed');
    await fixture.whenStable();
    expect(checked()).toEqual(['Shade']);
  });

  it('keeps the choice of a successful retry until the saved sun is read', async () => {
    await render('shade');
    radios()[0]!.click();
    fixture.componentRef.setInput('failures', 1);
    await fixture.whenStable();
    expect(checked()).toEqual(['Shade']);

    radios()[0]!.click();
    await fixture.whenStable();
    fixture.componentRef.setInput('failures', 0);
    await fixture.whenStable();
    expect(checked()).toEqual(['Full sun']);
    expect(page().querySelector('[role="alert"]')).toBeNull();

    fixture.componentRef.setInput('sun', 'full-sun');
    await fixture.whenStable();
    expect(checked()).toEqual(['Full sun']);
    // A later change from elsewhere still shows.
    fixture.componentRef.setInput('sun', 'partial-shade');
    await fixture.whenStable();
    expect(checked()).toEqual(['Partial shade']);
  });

  it('heads with the space in a list, in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await render('partial-shade');
    fixture.componentRef.setInput('heading', 'space');
    await fixture.whenStable();

    expect(text(page().querySelector('h3'))).toBe('West bed');
    expect(group().getAttribute('aria-label')).toBe('Ensoleillement : West bed');
    expect(checked()).toEqual(['Mi-ombre']);
    expect(text(clear())).toBe('Effacer');
  });
});
