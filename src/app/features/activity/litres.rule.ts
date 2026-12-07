/** A litres field read in either language: no amount, an amount, or not a valid amount. */
export type LitresField = { valid: true; litres?: number } | { valid: false };

const decimal = /^(\d+([.,]\d*)?|[.,]\d+)$/;

/** Reads "0,5" or "0.5". An empty field means no amount; zero and negatives are refused. */
export function parseLitres(text: string): LitresField {
  const trimmed = text.trim();
  if (!trimmed) {
    return { valid: true };
  }
  if (!decimal.test(trimmed)) {
    return { valid: false };
  }
  const litres = Number(trimmed.replace(',', '.'));
  return validLitres(litres) ? { valid: true, litres } : { valid: false };
}

/** A recorded amount of water must be a positive, finite number of litres. */
export function validLitres(litres: number): boolean {
  return Number.isFinite(litres) && litres > 0;
}
