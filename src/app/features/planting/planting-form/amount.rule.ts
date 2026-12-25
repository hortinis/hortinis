import { isAmount } from '../../plan/crop-project.rule';

/**
 * A number of seeds or plants as typed, with or without spaces between thousands: `null` when
 * empty, `undefined` when it is not a valid amount.
 */
export function parseAmount(text: string): number | null | undefined {
  const digits = text.replace(/\s/g, '');
  if (!digits) {
    return null;
  }
  const amount = Number(digits);
  return /^\d+$/.test(digits) && isAmount(amount) ? amount : undefined;
}
