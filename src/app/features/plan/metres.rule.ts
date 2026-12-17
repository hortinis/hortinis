const decimal = /^(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * Metres as typed, with a decimal point or comma in either language: `null` when empty,
 * `undefined` when it is not a number of zero or more.
 */
export function parseMetres(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  return decimal.test(trimmed) ? Number(trimmed.replace(',', '.')) : undefined;
}

/** Metres as a field and the plan show them: "1.25", or "1,25" in French. */
export function metresText(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 2, useGrouping: false }).format(
    value,
  );
}

/** "12 × 8 m", with a no-break space before the unit. */
export function sizeText(width: number, length: number, language: string): string {
  return `${metresText(width, language)} × ${metresText(length, language)}\u00a0m`;
}
