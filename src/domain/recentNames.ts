/** How many names the field offers. */
const LIMIT = 8

/** Names as they were written, each once, the most written first. */
export function namesByUse(names: readonly string[]): string[] {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))
    .map(([name]) => name)
}

/** The names written most often (companies, representatives), each once, most used first. */
export function recentNames(names: readonly string[], limit: number = LIMIT): string[] {
  return namesByUse(names.map((n) => n.trim()).filter((n) => n !== '')).slice(0, limit)
}
