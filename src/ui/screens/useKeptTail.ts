import { useEffect, type RefObject } from 'react'

/** Lines that go to the next page with the signatures, so these are never alone on one. */
const LINES_KEPT = 2

/**
 * Chrome keeps rows together past the first page only inside one table body that asks for it: a
 * `break-before: avoid` there, or before a block after the table, is ignored. So while the paper is
 * being made, the last lines, the totals and everything marked `data-tail` are copied into one
 * body at the end of the table, and the originals are hidden. Copies, so that the rows the app
 * renders are never moved.
 */
export function keepTail(root: HTMLElement): () => void {
  const tails = [...root.querySelectorAll<HTMLElement>('[data-tail]')]
  let before = tails[0]?.previousElementSibling ?? null
  while (before && !(before instanceof HTMLTableElement)) before = before.lastElementChild
  // A paper with no table right above its signatures is left to the browser.
  if (!(before instanceof HTMLTableElement)) return () => {}
  const table = before
  const bodies = [...table.tBodies]
  const lines = bodies.filter((body) => !body.hasAttribute('data-totals')).pop()
  const moved: HTMLElement[] = [
    ...[...(lines?.rows ?? [])].slice(-LINES_KEPT),
    ...bodies.filter((body) => body.hasAttribute('data-totals')).flatMap((body) => [...body.rows]),
    ...(table.tFoot?.rows ?? []),
  ]
  if (moved.length === 0) return () => {}

  const closing = document.createElement('tbody')
  closing.setAttribute('data-closing', '')
  closing.append(...moved.map((row) => row.cloneNode(true)))
  const cell = closing.insertRow().insertCell()
  cell.setAttribute('data-tail-cell', '')
  cell.colSpan = [...(table.tHead?.rows[0]?.cells ?? [])].reduce((n, c) => n + c.colSpan, 0) || 1
  cell.append(...tails.map((tail) => tail.cloneNode(true)))

  const originals = [...moved, ...tails]
  originals.forEach((el) => el.setAttribute('data-moved', ''))
  table.append(closing)
  return () => {
    closing.remove()
    originals.forEach((el) => el.removeAttribute('data-moved'))
  }
}

/** `keepTail` for as long as the browser is making paper of what `root` holds. */
export function useKeptTail(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let undo: (() => void) | null = null
    const restore = (): void => {
      undo?.()
      undo = null
    }
    const keep = (): void => {
      restore()
      if (root.current) undo = keepTail(root.current)
    }
    window.addEventListener('beforeprint', keep)
    window.addEventListener('afterprint', restore)
    return () => {
      window.removeEventListener('beforeprint', keep)
      window.removeEventListener('afterprint', restore)
      restore()
    }
  }, [root])
}
