import { useEffect, type RefObject } from 'react'

/** Lines that go to the next page with the signatures, so these are never alone on one. */
const LINES_KEPT = 2

/** The table or list that ends what is printed above `tail`, when it ends in one. */
function endingAbove(tail: Element): HTMLTableElement | HTMLUListElement | null {
  let found = tail.previousElementSibling
  while (found?.hasAttribute('data-screen-only')) found = found.previousElementSibling
  while (found && !(found instanceof HTMLTableElement) && !(found instanceof HTMLUListElement)) {
    found = found.lastElementChild
  }
  return found instanceof HTMLTableElement || found instanceof HTMLUListElement ? found : null
}

/** Copies of the last lines and the totals, with the signatures as a last row, in one table body. */
function closingBody(table: HTMLTableElement, tails: readonly HTMLElement[]) {
  const bodies = [...table.tBodies]
  const lines = bodies.filter((body) => !body.hasAttribute('data-totals')).pop()
  const moved: HTMLTableRowElement[] = [
    ...[...(lines?.rows ?? [])].slice(-LINES_KEPT),
    ...bodies.filter((body) => body.hasAttribute('data-totals')).flatMap((body) => [...body.rows]),
    ...(table.tFoot?.rows ?? []),
  ]
  if (moved.length === 0) return null

  const block = document.createElement('tbody')
  block.append(
    ...moved.map((row) => {
      const copy = row.cloneNode(true) as HTMLTableRowElement
      // What its body gave the row, such as the weight of a total, goes with it.
      copy.classList.add(...(row.parentElement?.classList ?? []))
      return copy
    }),
  )
  const cell = block.insertRow().insertCell()
  cell.setAttribute('data-tail-cell', '')
  cell.colSpan = [...(table.tHead?.rows[0]?.cells ?? [])].reduce((n, c) => n + c.colSpan, 0) || 1
  cell.append(...tails.map((tail) => tail.cloneNode(true)))
  return { block, moved }
}

/** The same for a list: its last lines and the signatures in one box. */
function closingBox(list: HTMLUListElement, tails: readonly HTMLElement[]) {
  const moved = [...list.children].slice(-LINES_KEPT) as HTMLElement[]
  if (moved.length === 0) return null
  const last = list.cloneNode(false) as HTMLUListElement
  last.append(...moved.map((line) => line.cloneNode(true)))
  const block = document.createElement('div')
  block.append(last, ...tails.map((tail) => tail.cloneNode(true)))
  return { block, moved }
}

/**
 * Chrome keeps lines together past the first page only inside one box that asks for it: a
 * `break-before: avoid` there is ignored. So while the paper is being made, the last lines, the
 * totals and everything marked `data-tail` are copied into one such box at the end of the table or
 * list, and the originals are hidden. Copies, so that the lines the app renders are never moved.
 * `data-screen-only` marks what is not printed and so does not come between.
 */
export function keepTail(root: HTMLElement): () => void {
  const tails = [...root.querySelectorAll<HTMLElement>('[data-tail]')]
  const above = tails[0] ? endingAbove(tails[0]) : null
  // A paper that ends in neither right above its signatures is left to the browser.
  if (!above) return () => {}
  const closing =
    above instanceof HTMLTableElement ? closingBody(above, tails) : closingBox(above, tails)
  if (!closing) return () => {}
  const { block, moved } = closing
  block.setAttribute('data-closing', '')

  const originals = [...moved, ...tails]
  originals.forEach((el) => el.setAttribute('data-moved', ''))
  if (above instanceof HTMLTableElement) above.append(block)
  else above.after(block)
  return () => {
    block.remove()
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
