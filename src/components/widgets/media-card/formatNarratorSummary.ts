/**
 * Splits the minified `narratorName` string (comma-joined, as sent by the server
 * for minified bookshelf rows) into individual names.
 */
function parseNarratorName(narratorName: string | null | undefined): string[] {
  if (typeof narratorName !== 'string') return []
  return narratorName
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
}

/**
 * Summarizes a book's narrators for compact card display: the first narrator
 * followed by "+N" for the remaining count when there are multiple
 * (e.g. "Nigel Planer +2"). Returns '' when the book has no narrators.
 *
 * Handles both server payload shapes: expanded items include the `narrators`
 * array, while minified bookshelf rows only include the comma-joined
 * `narratorName` string.
 */
export function formatNarratorSummary(narrators: string[] | null | undefined, narratorName: string | null | undefined): string {
  const names = (Array.isArray(narrators) && narrators.length > 0 ? narrators : parseNarratorName(narratorName)).filter(
    (name) => typeof name === 'string' && name.length > 0
  )
  if (names.length === 0) return ''
  const [first, ...rest] = names
  return rest.length > 0 ? `${first} +${rest.length}` : first
}
