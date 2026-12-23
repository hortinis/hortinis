import { type CatalogText } from '../suggestion';

/** A number with its own minus sign; the dash of a range or a compound word is no sign. */
const number = String.raw`((?:(?<![\p{L}\d°])[-−–])?\d+(?:[.,]\d+)?)`;
/** A number or two: "40", "40–45", "40°–45", "95 à 105", "36 and 40" or "36 ou 40". */
const figures = String.raw`${number}(?:(?:\s?°)?(\s*[–-]\s*|\s(?:to|and|or|à|et|ou)\s)${number})?`;
/** One or two temperatures in °F, with the source's own °C after them. */
const fahrenheit = new RegExp(String.raw`${figures}\s*°\s?F\b(\s*\([^()]*°\s?C\))?`, 'gu');
/** The °F a source gives after its own °C: "4 °C (39 °F)". */
const repeated = new RegExp(String.raw`(°\s?C)\s*\((?:about |environ )?${figures}\s*°\s?F\)`, 'gu');

/** Words right after or before a temperature that make it a difference. */
const differenceAfter =
  /^\s+(?:warmer|cooler|colder|hotter|higher|lower|(?:of\s+)?(?:warming|cooling|rise|drop)|de\s+(?:plus|moins|réchauffement|refroidissement|hausse|baisse)|d[’']écart|plus\s+(?:chaud|froid|élevé|bas))(?!\p{L})/iu;
const differenceBefore = [
  /(?<!\p{L})(?:warming|cooling|rise|drop|increase|decrease|difference)(?:\s+in\s+\p{L}+)?\s+of\s+(?:(?:about|up\s+to|between)\s+)?$/iu,
  /(?<!\p{L})by\s+(?:(?:about|up\s+to|between)\s+)?$/iu,
  // "un réchauffement de", "une baisse de la température de", "réchauffe le sol de"
  /(?<!\p{L})(?:réchauff|refroidi|hausse|baisse|abaiss|augment|diminu|élève|élévation|écart|différence)\p{L}*(?:\s+(?:de\s+)?(?:la\s|le\s|les\s|l[’'])\p{L}+)?\s+(?:de|d[’'])\s*(?:environ\s+)?$/iu,
];

/** With a no-break space, so a line never starts with the unit. */
const unit = '\u00a0°C';

/** A temperature in °F as whole degrees Celsius. */
export function celsius(degrees: number): number {
  return whole(((degrees - 32) * 5) / 9);
}

/** Rounded to a whole number, never `-0`. */
function whole(value: number): number {
  return Math.round(value) + 0;
}

/**
 * Catalog text with every °F as whole °C, the one change Hortinis makes to written text
 * (ADR-0025). A difference is scaled only. Where the source gives °C too, its value is kept.
 */
export function inCelsius(text: CatalogText): CatalogText {
  return typeof text === 'string'
    ? convert(text, 'to')
    : { en: convert(text.en, 'to'), fr: convert(text.fr, 'à') };
}

function convert(text: string, to: string): string {
  return text
    .replace(repeated, '$1')
    .replace(
      fahrenheit,
      (
        match: string,
        first: string,
        separator: string | undefined,
        second: string | undefined,
        own: string | undefined,
        offset: number,
        all: string,
      ) => {
        if (own) {
          return own.trim().slice(1, -1);
        }
        const difference =
          differenceAfter.test(all.slice(offset + match.length)) ||
          differenceBefore.some((words) => words.test(all.slice(0, offset)));
        const convertOne = (value: string) => {
          const degrees = Number(value.replace(',', '.').replace(/^[−–]/, '-'));
          return difference ? whole((degrees * 5) / 9) : celsius(degrees);
        };
        const from = convertOne(first);
        if (separator === undefined || second === undefined) {
          return `${signed(from)}${unit}`;
        }
        const until = convertOne(second);
        const dash = /[–-]/.test(separator);
        if (from === until && (dash || /or|ou/.test(separator))) {
          return `${signed(from)}${unit}`;
        }
        // A dash next to a minus sign is hard to read: "−1 to 0 °C".
        const joined = dash && (from < 0 || until < 0) ? ` ${to} ` : separator;
        return `${signed(from)}${joined}${signed(until)}${unit}`;
      },
    );
}

function signed(value: number): string {
  return value < 0 ? `−${-value}` : String(value);
}
