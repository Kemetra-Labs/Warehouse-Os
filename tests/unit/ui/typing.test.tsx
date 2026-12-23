import { act, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatExpiry, parseExpiryInput } from '../../../src/domain/fieldInput'
import { ParsedField, type Parsed } from '../../../src/ui/components/ParsedField'
import { QtyStepper } from '../../../src/ui/components/QtyStepper'
import { SizeText } from '../../../src/ui/components/SizeText'
import { click, type } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const render = (el: ReactElement): void => act(() => root.render(el))
const input = (): HTMLInputElement => host.querySelector('input')!
/** The part of the field's text that the next key replaces. */
const selected = (): string => input().value.slice(input().selectionStart!, input().selectionEnd!)
const caretAtEnd = (): void => input().setSelectionRange(input().value.length, input().value.length)

describe('a quantity is typed over', () => {
  it('selects the old number, again after the tap that brought the focus', () => {
    render(<QtyStepper value={12} label="الكمية" onCommit={vi.fn()} />)
    act(() => input().focus())
    expect(selected()).toBe('12')
    caretAtEnd() // what the browser does where the finger lands
    click(input())
    expect(selected()).toBe('12')
  })

  it('leaves the caret alone on a later tap, and once typing started', () => {
    render(<QtyStepper value={12} label="الكمية" onCommit={vi.fn()} />)
    act(() => input().focus())
    click(input())
    caretAtEnd()
    click(input())
    expect(selected()).toBe('')

    act(() => input().blur())
    act(() => input().focus())
    type(input(), '34')
    caretAtEnd()
    click(input())
    expect(selected()).toBe('')
  })

  it('keeps a part that was selected by dragging', () => {
    render(<QtyStepper value={12} label="الكمية" onCommit={vi.fn()} />)
    act(() => input().focus())
    input().setSelectionRange(0, 1)
    click(input())
    expect(selected()).toBe('1')
  })
})

describe('an expiry typed with no slash', () => {
  const parse = (text: string): Parsed<string | null> => {
    const got = parseExpiryInput(text)
    return got.kind === 'bad'
      ? { ok: false }
      : { ok: true, value: got.kind === 'ok' ? got.value : null }
  }

  it('shows how it was understood once the field is left, and keeps text it cannot read', () => {
    const onCommit = vi.fn()
    function Expiry() {
      const [value, setValue] = useState<string | null>(null)
      return (
        <ParsedField<string | null>
          label="الصلاحية"
          value={value}
          tidies
          format={formatExpiry}
          parse={parse}
          onCommit={(next) => {
            onCommit(next)
            setValue(next)
          }}
        />
      )
    }
    render(<Expiry />)
    act(() => input().focus())
    type(input(), '032031')
    expect(onCommit).toHaveBeenLastCalledWith('2031-03')
    expect(input().value).toBe('032031')
    act(() => input().blur())
    expect(input().value).toBe('03/2031')

    act(() => input().focus())
    type(input(), '132031')
    act(() => input().blur())
    expect(input().value).toBe('132031')
    expect(input().getAttribute('aria-invalid')).toBe('true')
  })
})

describe('SizeText', () => {
  const parts = (): (readonly [string | null, string | null])[] =>
    [...host.querySelectorAll('bdi')].map((b) => [b.getAttribute('dir'), b.textContent])

  it('reads a measure left to right', () => {
    render(<SizeText size="4.5 × 12" />)
    expect(parts()).toEqual([['ltr', '4.5 × 12']])
  })

  it('keeps the sign of a measure with it', () => {
    render(<SizeText size="مسمار Ø4.5 يمين" />)
    expect(parts()[1]).toEqual(['ltr', 'Ø4.5'])
    render(<SizeText size="+10° شمال" />)
    expect(parts()[1]).toEqual(['ltr', '+10°'])
  })

  it('reads a size with an Arabic word right to left, each measure kept whole', () => {
    render(<SizeText size="9 ثقوب" />)
    expect(parts()).toEqual([
      ['rtl', '9 ثقوب'],
      ['ltr', '9'],
    ])
    render(<SizeText size="مقاس 4.5 × 12 (يمين)" />)
    expect(parts()).toEqual([
      ['rtl', 'مقاس 4.5 × 12 (يمين)'],
      ['ltr', '4.5 × 12'],
    ])
  })
})
