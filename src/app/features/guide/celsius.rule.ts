import { type CatalogText } from '../suggestion';

/** "32 °F", "40–45 °F", "40 to 45 °F", "95 à 105 °F" or "36 et 40 °F", and the source's own °C. */
const fahrenheit =
  /(\d+(?:[.,]\d+)?)(?:(\s*[–-]\s*|\s(?:to|à|et)\s)(\d+(?:[.,]\d+)?))?\s*°\s?F\b(\s*\([^()]*°\s?C\))?/g;

/** Words that make the temperature a difference, such as "2–3 °F of warming". */
const differenceAfter = /^\s+of\s+(?:warming|cooling)\b/;
const differenceBefore = /(?:réchauffement|refroidissement)\s+de\s+$/;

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
  return text.replace(
    fahrenheit,
    (
      match: string,
      first: string,
      separator: string | undefined,
      second: string | undefined,
      own: string | undefined,
      offset: number,
    ) => {
      if (own) {
        return own.trim().slice(1, -1);
      }
      const difference =
        differenceAfter.test(text.slice(offset + match.length)) ||
        differenceBefore.test(text.slice(0, offset));
      const degrees = (value: string) => {
        const number = Number(value.replace(',', '.'));
        return difference ? whole((number * 5) / 9) : celsius(number);
      };
      const from = degrees(first);
      if (separator === undefined || second === undefined) {
        return `${signed(from)}${unit}`;
      }
      const until = degrees(second);
      const dash = /[–-]/.test(separator);
      if (from === until && dash) {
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
