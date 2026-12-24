/** The forms a counted noun takes: "سطر واحد", "سطرين", "3 سطور", "11 سطر". */
interface Noun {
  readonly one: string
  readonly two: string
  readonly few: string
  readonly many: string
}

const NOUNS = {
  line: { one: 'سطر واحد', two: 'سطرين', few: 'سطور', many: 'سطر' },
  piece: { one: 'قطعة واحدة', two: 'قطعتين', few: 'قطع', many: 'قطعة' },
  item: { one: 'صنف واحد', two: 'صنفين', few: 'أصناف', many: 'صنف' },
  day: { one: 'يوم واحد', two: 'يومين', few: 'أيام', many: 'يوم' },
} as const satisfies Record<string, Noun>

/** How many days ago, the way it is said: "النهارده", "من يومين", "من 12 يوم". */
export function daysAgo(n: number): string {
  if (n <= 0) return 'النهارده'
  return n === 1 ? 'من يوم' : `من ${countOf(n, 'day')}`
}

/** A count with its noun, the way it is said. */
export function countOf(n: number, noun: keyof typeof NOUNS): string {
  const forms = NOUNS[noun]
  if (n === 1) return forms.one
  if (n === 2) return forms.two
  const rest = n % 100
  return `${n} ${rest >= 3 && rest <= 10 ? forms.few : forms.many}`
}
