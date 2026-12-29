import { TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { cropFacts, day } from './planning-facts.rule.fixture';
import { SeasonWhy } from './season-why-text';

describe('SeasonWhy', () => {
  it.each([
    ['en', 'No space has 10 m² free from 15 April.'],
    ['fr', 'Aucun espace n’a 10 m² de libre dès le 15 avril.'],
  ])('says nothing of the sun for a crop whose need is not known, in %s', (chosen, wanted) => {
    const language = TestBed.inject(AppLanguage);
    language.select(chosen);
    const facts = cropFacts({ spacing: { sown: [10, 10] } });
    delete facts.sun;
    const row: SeasonRow = {
      id: 'crop' as HortinisUuid,
      crop: { source: 'catalog', subjectId: 'crop', release: 'r13', names: { en: 'Crop' } },
      start: 'sown',
      dates: { start: day('2027-04-15'), end: day('2027-04-30') },
      entry: { kind: 'area', squareMetres: 10 },
      left: { space: 'none-fits' },
    };
    const bed: Space = {
      id: 'bed' as HortinisUuid,
      gardenId: 'garden' as HortinisUuid,
      name: 'Bed',
      rectangle: { x: 0, y: 0, width: 1, length: 1 },
    };
    const why = new SeasonWhy(language, day('2027-01-19'), [bed], {
      rows: [row],
      spaces: [bed],
      plantings: [],
      projects: [],
      facts: new Map([[row.id, facts]]),
      today: day('2027-01-19'),
    });
    expect(why.marks(row).left?.replace(/\u00a0/g, ' ')).toBe(wanted);
    expect(why.space(row)?.title).toBe(why.marks(row).left);
    language.select('en');
  });
});
