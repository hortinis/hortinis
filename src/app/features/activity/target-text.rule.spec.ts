import { type HortinisUuid } from '../../utils/uuid-v7';
import { targetText } from './target-text.rule';

const spaceId = 'space' as HortinisUuid;

describe('targetText', () => {
  it('writes a whole space as its name', () => {
    expect(targetText({ kind: 'space', spaceId, spaceName: 'Patio container' }, 'en')).toBe(
      'Patio container',
    );
  });

  it('writes a planting with its variety and space in the app language', () => {
    const target = {
      kind: 'planting' as const,
      plantingId: 'basil' as HortinisUuid,
      spaceId,
      spaceName: 'Herb spiral',
      crop: {
        source: 'catalog' as const,
        subjectId: 'basil',
        release: 'r1',
        names: { en: 'Basil', fr: 'Basilic' },
      },
      variety: { source: 'own' as const, name: 'Genovese' },
    };
    expect(targetText(target, 'en')).toBe('Basil · Genovese · Herb spiral');
    expect(targetText(target, 'fr')).toBe('Basilic · Genovese · Herb spiral');
  });
});
