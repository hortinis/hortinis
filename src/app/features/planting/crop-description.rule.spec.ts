import { type CatalogRecord } from '../suggestion/catalog-evidence.rule';
import { cropDescription } from './crop-description.rule';

function fact(id: string, en: string, extra: object = {}): CatalogRecord {
  return {
    id,
    status: 'active',
    subject: { type: 'cultivar', id: 'variety' },
    predicate: 'cultivar_description',
    reviewId: 'accepted',
    value: { description: { en, fr: `fr: ${en}` } },
    ...extra,
  };
}

const concept = { subject: { type: 'plant-concept', id: 'crop' } };
const grade = { value: { description: { en: 'A', fr: 'A' }, scheme: 'cooking-quality' } };
const reviews = new Map<string, CatalogRecord>(
  ['accepted', 'unreviewed', 'rejected', 'superseded'].map((status) => [
    status,
    { id: status, status },
  ]),
);

describe('cropDescription', () => {
  it.each<[string, CatalogRecord[], string | undefined]>([
    [
      'a plant concept by its display description',
      [fact('a', 'A crop.', { ...concept, predicate: 'display_description' })],
      'a',
    ],
    ['a cultivar by its cultivar description', [fact('a', 'A variety.')], 'a'],
    ['a concept with a cultivar description', [fact('a', 'A crop.', concept)], undefined],
    [
      'a cultivar with a display description',
      [fact('a', 'A variety.', { predicate: 'display_description' })],
      undefined,
    ],
    ['a sentence before a fragment', [fact('a', 'red Batavia'), fact('b', 'A lettuce.')], 'b'],
    ['the lowest ID among sentences', [fact('b', 'Second.'), fact('a', 'First.')], 'a'],
    ['the lowest ID among fragments', [fact('b', 'second'), fact('a', 'first')], 'a'],
    ['a fragment alone', [fact('a', 'Conical root')], 'a'],
    ['a coded grade alone', [fact('a', 'A', grade)], undefined],
    ['a fragment over a coded grade', [fact('a', 'A', grade), fact('b', 'firm flesh')], 'b'],
    ['an unreviewed fact', [fact('a', 'Text.', { reviewId: 'unreviewed' })], 'a'],
    ['a fact whose review is missing', [fact('a', 'Text.', { reviewId: 'missing' })], 'a'],
    ['a rejected fact', [fact('a', 'Text.', { reviewId: 'rejected' })], undefined],
    ['a superseded fact', [fact('a', 'Text.', { reviewId: 'superseded' })], undefined],
    [
      'a fragment when the sentence was rejected',
      [fact('a', 'Text.', { reviewId: 'rejected' }), fact('b', 'fragment')],
      'b',
    ],
    ['an inactive fact', [fact('a', 'Text.', { status: 'retired' })], undefined],
    ['no fact', [], undefined],
  ])('picks for %s', (_, facts, expected) => {
    expect(cropDescription(facts, reviews)?.fact.id).toBe(expected);
  });

  it('returns both languages with the fact', () => {
    const only = fact('a', 'A lettuce.');

    expect(cropDescription([only], reviews)).toEqual({
      text: { en: 'A lettuce.', fr: 'fr: A lettuce.' },
      fact: only,
    });
  });
});
