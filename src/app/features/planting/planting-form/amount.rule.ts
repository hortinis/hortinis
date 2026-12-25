import { type Language } from '../../../localization/app-language';
import { isAmount } from '../../plan/crop-project.rule';

/** Digits in groups of three, apart by one space, no-break spaces included: "1 000". */
const spaced = /^[1-9]\d{0,2}(\s\d{3})+$/;
/** The same with commas, as English writes them: "1,000". */
const commas = /^[1-9]\d{0,2}(,\d{3})+$/;

/**
 * A number of seeds or plants as typed, with or without its thousands apart: `null` when empty,
 * `undefined` when it is not a valid amount.
 */
export function parseAmount(text: string, language: Language): number | null | undefined {
  const typed = text.trim();
  if (!typed) {
    return null;
  }
  const grouped = spaced.test(typed) || (language === 'en' && commas.test(typed));
  const digits = grouped ? typed.replace(/[\s,]/g, '') : typed;
  const amount = Number(digits);
  return /^\d+$/.test(digits) && isAmount(amount) ? amount : undefined;
}
