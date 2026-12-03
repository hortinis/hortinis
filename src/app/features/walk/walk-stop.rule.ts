/** Anything the walk can select by stable ID, such as a garden or a space. */
interface Identified {
  readonly id: string;
}

/**
 * Returns the item with `rememberedId` if it is still listed, otherwise the first item, and
 * `null` for an empty list. Matching uses only the ID, so a renamed item keeps its place.
 */
export function rememberedOrFirst<T extends Identified>(
  items: readonly T[],
  rememberedId: string | null,
): T | null {
  return items.find((item) => item.id === rememberedId) ?? items[0] ?? null;
}

/**
 * Returns the stop after `currentId` in list order and wraps from the last stop to the first.
 * Returns `null` with fewer than two stops, and the first stop if `currentId` is not listed.
 */
export function nextStop<T extends Identified>(
  stops: readonly T[],
  currentId: string | null,
): T | null {
  if (stops.length < 2) {
    return null;
  }
  const index = stops.findIndex((stop) => stop.id === currentId);
  return stops[(index + 1) % stops.length] ?? null;
}
