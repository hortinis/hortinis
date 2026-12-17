import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type CatalogWindowItem } from '../suggestion';
import { CatalogWindows } from './catalog-windows';

const item: CatalogWindowItem = {
  ruleId: 'rule',
  action: 'sow_indoors_or_undercover',
  timing: { kind: 'dates', start: { month: 2, day: 29 }, end: { month: 3, day: 31 } },
  regions: ['France (Bordeaux)'],
  growingSystem: 'indoor_or_undercover',
  qualifications: [],
  scope: 'crop',
  subjectId: 'crop',
  subjectNames: { en: 'Crop' },
  reviewStatus: 'accepted',
  release: '1.0.0',
};

describe('CatalogWindows', () => {
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => TestBed.configureTestingModule({ imports: [MatIconTestingModule] }));

  async function render() {
    const fixture = TestBed.createComponent(CatalogWindows);
    fixture.componentRef.setInput('windows', {
      status: 'windows',
      release: '1.0.0',
      items: [item],
    });
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('shows 29 February as written, in English and French', async () => {
    const root = await render();
    expect(text(root.querySelector('.window__when'))).toBe('29 February to 31 March');

    TestBed.inject(AppLanguage).select('fr');
    const french = await render();
    expect(text(french.querySelector('.window__when'))).toBe('Du 29 février au 31 mars');
  });
});
