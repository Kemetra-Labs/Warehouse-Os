/** How many names the field offers. */
const LIMIT = 8

/** The names written most often (companies, representatives), each once, most used first. */
export function recentNames(names: readonly string[], limit: number = LIMIT): string[] {
  const counts = new Map<string, number>()
  for (const name of names) {
    const clean = name.trim()
    if (clean !== '') counts.set(clean, (counts.get(clean) ?? 0) + 1)
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))
    .slice(0, limit)
    .map(([name]) => name)
}
