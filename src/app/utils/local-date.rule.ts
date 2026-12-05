declare const localDateBrand: unique symbol;

/** A calendar day in the gardener's local time zone, formatted as `YYYY-MM-DD`. */
export type LocalDate = string & { readonly [localDateBrand]: true };

export function toLocalDate(instant: Date): LocalDate {
  const year = String(instant.getFullYear()).padStart(4, '0');
  const month = String(instant.getMonth() + 1).padStart(2, '0');
  const day = String(instant.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}` as LocalDate;
}
