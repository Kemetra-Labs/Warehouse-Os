import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { vouchers, type SignedPage, type Voucher } from '../../../src/domain/signedPapers'
import { SignedPapersView } from '../../../src/ui/screens/SignedPapersScreen'
import { buttonByText, click, flush, type } from '../../helpers/dom'
import { receiptDoc } from '../../helpers/exportFixtures'
import { ean, fakeScanSource } from '../../helpers/fakeScanSource'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const all = vouchers(
  [receiptDoc({ id: 'r-1', deliveryNo: '11' }), receiptDoc({ id: 'r-2', deliveryNo: '22' })],
  [],
  [],
  [],
)
const [one, two] = all as [Voucher, Voucher]
const signed: ReadonlyMap<string, readonly SignedPage[]> = new Map([
  [two.docId, [{ id: 'p', docId: two.docId, at: 1 }]],
])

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
  vi.restoreAllMocks()
})

function Where() {
  const { pathname, hash } = useLocation()
  return <output>{pathname + hash}</output>
}
const where = () => host.querySelector('output')?.textContent
const alertText = () => host.querySelector('[role=alert]')?.textContent

async function mount(over: Partial<Parameters<typeof SignedPapersView>[0]> = {}, camera = true) {
  const fake = fakeScanSource({ camera })
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/signed']}>
        <SignedPapersView
          all={all}
          unsigned={[one]}
          known
          denied={false}
          signed={signed}
          scanSource={fake.source}
          {...over}
        />
        <Where />
      </MemoryRouter>,
    ),
  )
  await flush()
  return (rawValue: string) => act(() => fake.emit({ ...ean(rawValue), format: 'code_128' }))
}

it('opens the document of a paper: on its photos when it has none, on top when it has', async () => {
  const scan = await mount()
  scan(one.code)
  expect(where()).toBe(toHash(one))
  act(() => root.unmount())
  root = createRoot(host)
  const again = await mount()
  again(two.code)
  expect(where()).toBe(two.link)
})
const toHash = (v: Voucher): string => `${v.link}#signed-${v.docId}`

it('says why another code opens nothing', async () => {
  const scan = await mount()
  scan('6221234567890')
  expect(alertText()).toContain('مش بتاع إذن')
  expect(where()).toBe('/signed')
})

it('takes the code typed, and says when this device does not hold its document', async () => {
  await mount({}, false)
  expect(host.textContent).toContain('الكاميرا مش شغالة')
  const input = host.querySelector('input')!
  type(input, 'w00000000')
  click(buttonByText(host, 'افتح الإذن'))
  expect(alertText()).toContain('مش موجود على الجهاز')
  type(input, one.code.toLowerCase().replace('-', ' '))
  click(buttonByText(host, 'افتح الإذن'))
  expect(where()).toBe(toHash(one))
})

it('asks which, when two documents share a code', async () => {
  const twin = { ...two, code: one.code }
  const scan = await mount({ all: [one, twin] })
  scan(one.code)
  expect(where()).toBe('/signed')
  const links = host.querySelectorAll('ul[aria-label="الأذون بنفس الكود"] a')
  expect([...links].map((a) => a.getAttribute('href'))).toEqual([toHash(one), toHash(two)])
})

it('lists what has no copy, and does not guess before it is known', async () => {
  await mount()
  const list = 'ul[aria-label="أذون من غير ورقة موقّعة"] a'
  expect(host.querySelector(list)?.getAttribute('href')).toBe(toHash(one))
  await mount({ unsigned: [], known: false })
  expect(host.textContent).toContain('لسه ما عرفناش')
  await mount({ unsigned: [], denied: true })
  expect(host.textContent).toContain('تتنشر على السيرفر')
  await mount({ unsigned: [] })
  expect(host.textContent).toContain('كل الأذون الجديدة ليها ورقة موقّعة')
})
