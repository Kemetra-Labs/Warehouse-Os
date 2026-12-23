import { afterEach, describe, expect, it } from 'vitest'
import { keepTail } from '../../../src/ui/screens/useKeptTail'

const PAPER = `
  <table>
    <thead><tr><th>م</th><th colspan="2">الصنف</th></tr></thead>
    <tbody><tr><td>1</td></tr><tr><td>2</td></tr><tr><td>3</td></tr></tbody>
    <tbody data-totals><tr><td>الإجمالي</td></tr></tbody>
  </table>
  <div data-tail>الإمضاء</div>
  <p data-tail>طُبع</p>`

const root = (html: string): HTMLElement => {
  const el = document.createElement('div')
  el.innerHTML = html
  document.body.append(el)
  return el
}
const texts = (list: Iterable<Element>): string[] => [...list].map((el) => el.textContent ?? '')

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the end of a printed table', () => {
  it('copies the last lines, the totals and the signatures into one body, then puts it back', () => {
    const paper = root(PAPER)
    const was = paper.innerHTML
    const undo = keepTail(paper)
    const rows = paper.querySelectorAll('tbody[data-closing] > tr')
    expect(texts(rows)).toEqual(['2', '3', 'الإجمالي', 'الإمضاءطُبع'])
    expect(rows[3]?.querySelector('td')?.colSpan).toBe(3)
    // The originals are hidden, not moved: the app still finds its rows where it put them.
    expect(texts(paper.querySelectorAll('tr[data-moved]'))).toEqual(['2', '3', 'الإجمالي'])
    expect(paper.querySelectorAll('tbody:first-of-type tr')).toHaveLength(3)
    undo()
    expect(paper.innerHTML).toBe(was)
  })

  it('takes a foot, and finds a table inside what comes before the signatures', () => {
    const paper = root(
      `<div><table><tbody><tr><td>1</td></tr></tbody><tfoot><tr><td>الإجمالي</td></tr></tfoot></table></div>
       <footer data-tail>الإمضاء</footer>`,
    )
    keepTail(paper)
    expect(texts(paper.querySelectorAll('tbody[data-closing] > tr'))).toEqual([
      '1',
      'الإجمالي',
      'الإمضاء',
    ])
  })

  it('leaves a paper with no table above its signatures to the browser', () => {
    const paper = root(
      '<table><tbody><tr><td>1</td></tr></tbody></table><p>كلام</p><p data-tail>x</p>',
    )
    const was = paper.innerHTML
    keepTail(paper)
    expect(paper.innerHTML).toBe(was)
  })
})
