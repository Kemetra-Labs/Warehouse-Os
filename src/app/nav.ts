export type NavIcon = 'home' | 'items' | 'movements' | 'more' | 'receive' | 'issue'

export interface NavItem {
  readonly to: string
  readonly label: string
  readonly icon: NavIcon
  readonly end?: boolean
}

/**
 * The four places, in reading order (RTL: the first sits at the right). On a phone they are the
 * bottom bar, two either side of the centre +; on a wide screen they are the side rail.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'الرئيسية', icon: 'home', end: true },
  { to: '/items', label: 'الأصناف', icon: 'items' },
  { to: '/movements', label: 'الحركات', icon: 'movements' },
  { to: '/more', label: 'المزيد', icon: 'more' },
]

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
