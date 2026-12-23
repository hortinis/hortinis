import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../../localization/app-language';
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
  template: '<hortinis-crop-fields [fields]="fields" [catalog]="catalog" />',
})
class Host {
  readonly catalog = catalog;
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
      'Aubergine 2 catalog varieties A heat-loving crop.',
      'Chinese-type aubergine 1 catalog variety A slender aubergine.',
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
      'Chinese-type aubergine EN nom anglais 1 variété au catalogue Une aubergine fine.',
    );
    expect(option.querySelector('.option__name [lang]')?.getAttribute('lang')).toBe('en');
    expect(option.querySelector('.option__description')?.getAttribute('lang')).toBe('fr');

    TestBed.inject(AppLanguage).select('en');
    await fixture.whenStable();
    expect(text(options()[0])).toBe(
      'Chinese-type aubergine 1 catalog variety A slender aubergine.',
    );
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
});
