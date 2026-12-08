const COMBINING_MARKS = /\p{Mn}+/gu;

/**
 * Normalizes text for search and EPG matching: lowercase without accents/diacritics.
 * Mirrors Android's TextNormalizer.searchKey ("Canal+ Acción" -> "canal+ accion").
 */
export function searchKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .trim();
}
