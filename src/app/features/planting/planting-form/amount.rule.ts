import { type Language } from '../../../localization/app-language';
import { isAmount } from '../../plan/crop-project.rule';

/**
 * A number of seeds or plants as typed, with or without spaces between thousands, or commas in
 * English ("1,000"): `null` when empty, `undefined` when it is not a valid amount.
 */
export function parseAmount(text: string, language: Language): number | null | undefined {
  let digits = text.replace(/\s/g, '');
  if (language === 'en' && /^[1-9]\d{0,2}(,\d{3})+$/.test(digits)) {
    digits = digits.replaceAll(',', '');
  }
  if (!digits) {
    return null;
  }
  const amount = Number(digits);
  return /^\d+$/.test(digits) && isAmount(amount) ? amount : undefined;
}
