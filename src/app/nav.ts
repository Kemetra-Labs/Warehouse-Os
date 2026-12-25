export type NavIcon = 'home' | 'items' | 'documents' | 'more' | 'receive' | 'issue'

export interface NavItem {
  readonly to: string
  readonly label: string
  readonly icon: NavIcon
}

/**
 * The four places, in reading order (RTL: the first sits at the right). On a phone they are the
 * bottom bar, two either side of the centre +; on a wide screen they are the side rail.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'الرئيسية', icon: 'home' },
  { to: '/items', label: 'الأصناف', icon: 'items' },
  { to: '/documents', label: 'المستندات', icon: 'documents' },
  { to: '/more', label: 'المزيد', icon: 'more' },
]

/** The screens that belong to each place but do not live under its address. */
const BELONGS: readonly (readonly [RegExp, string])[] = [
  [/^\/items(\/|$)/, '/items'],
  [/^\/(documents|movements)(\/|$)/, '/documents'],
  [
    /^\/(more|exports|import|settings|unsent|reports|count|company-return|loans|signed|training)(\/|$)/,
    '/more',
  ],
]

/** The place to light in the navigation: a sub-screen lights the one it was opened from. */
export function placeOf(pathname: string): string {
  return BELONGS.find(([pattern]) => pattern.test(pathname))?.[1] ?? '/'
}

const MORE = { to: '/more', label: 'المزيد' }

/**
 * Where a sub-screen goes back to; null on a place, on a task (which has its own way out), and on
 * the screens that carry their own link (the reports, the item card).
 */
export function backOf(pathname: string): { readonly to: string; readonly label: string } | null {
  if (/^\/(exports|import|settings|unsent|count|training)\/?$/.test(pathname)) return MORE
  if (/^\/items\/(new|categories|locations)$/.test(pathname))
    return { to: '/items', label: 'الأصناف' }
  const edit = /^(\/items\/[^/]+)\/edit$/.exec(pathname)
  return edit?.[1] ? { to: edit[1], label: 'كارت الصنف' } : null
}

/** The two jobs behind the +: a sheet on a phone, two buttons in the rail on a wide screen. */
export const QUICK_ACTIONS: readonly NavItem[] = [
  { to: '/receive', label: 'استلام', icon: 'receive' },
  { to: '/issue', label: 'صرف', icon: 'issue' },
]

/**
 * A receipt, an issue or a count in progress: the flow gets the whole screen, with no bottom bar and no +.
 * The flow has its own way out.
 */
export function isTaskPath(pathname: string): boolean {
  return /^\/((receive|issue)(\/|$)|count\/.)/.test(pathname)
}

export const HOSPITAL_NAME = 'مستشفى القناطر الخيرية'
export const STORE_NAME = 'مخزن الشرائح والمسامير'
