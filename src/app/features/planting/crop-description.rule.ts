import { type CatalogRecord, object } from '../suggestion/catalog-evidence.rule';

/** A subject's short catalog description, with the fact it came from. */
export interface CropDescription {
  text: { en: string; fr: string };
  fact: CatalogRecord;
}

/** The predicate that describes each subject type. */
const predicates: Readonly<Record<string, string>> = {
  'plant-concept': 'display_description',
  cultivar: 'cultivar_description',
};

/** Whether a fact is an active description of its subject. A coded grade is not one. */
export function isDescriptionFact(fact: CatalogRecord): boolean {
  const type = object(fact['subject'])['type'];
  return (
    fact['status'] === 'active' &&
    typeof type === 'string' &&
    fact['predicate'] === predicates[type] &&
    object(fact['value'])['scheme'] === undefined
  );
}

/**
 * The description to show for one subject, from its facts and their reviews by ID. A full
 * sentence comes before a fragment, then the lowest fact ID wins.
 */
export function cropDescription(
  facts: readonly CatalogRecord[],
  reviews: ReadonlyMap<string, CatalogRecord>,
): CropDescription | undefined {
  const isSentence = ({ text }: CropDescription) => text.en.trimEnd().endsWith('.');
  return facts
    .filter((fact) => {
      const status = reviews.get(String(fact['reviewId']))?.['status'];
      return isDescriptionFact(fact) && status !== 'rejected' && status !== 'superseded';
    })
    .flatMap((fact): CropDescription[] => {
      const { en, fr } = object(object(fact['value'])['description']);
      return typeof en === 'string' && typeof fr === 'string' ? [{ text: { en, fr }, fact }] : [];
    })
    .sort(
      (a, b) => Number(isSentence(b)) - Number(isSentence(a)) || a.fact.id.localeCompare(b.fact.id),
    )[0];
}
