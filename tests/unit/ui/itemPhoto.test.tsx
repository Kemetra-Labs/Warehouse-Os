import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhotoError } from '../../../src/data/shrinkPhoto'
import { ItemPhoto } from '../../../src/ui/screens/ItemPhoto'
import { buttonByText, click, flush } from '../../helpers/dom'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  photos: new Map<string, { itemCode: string; small: string; version: string }>(),
  denied: false,
  save: vi.fn(),
  remove: vi.fn(),
  large: vi.fn(),
  shrink: vi.fn(),
}))
vi.mock('../../../src/data/PhotosProvider', () => ({
  usePhotos: () => ({ photos: mocks.photos, loaded: true, denied: mocks.denied }),
}))
vi.mock('../../../src/data/repos/photos', () => ({
  savePhoto: mocks.save,
  deletePhoto: mocks.remove,
  readLargePhoto: mocks.large,
}))
vi.mock('../../../src/data/shrinkPhoto', async (original) => ({
  ...(await original<typeof import('../../../src/data/shrinkPhoto')>()),
  shrinkPhoto: mocks.shrink,
}))

const PAIR = { small: 'data:image/jpeg;base64,s', large: 'data:image/jpeg;base64,l' }
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  mocks.photos = new Map()
  mocks.denied = false
  mocks.save.mockReset().mockResolvedValue(undefined)
  mocks.remove.mockReset().mockResolvedValue(undefined)
  mocks.large.mockReset().mockResolvedValue(PAIR.large)
  mocks.shrink.mockReset().mockResolvedValue(PAIR)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(): Promise<void> {
  await act(async () => root.render(<ItemPhoto code="SCR-01" name="مسمار" />))
  await flush()
}
/** The tile beside the name: the photo, or the place to add one. */
const openSheet = (): void => click(host.querySelector('button'))
async function pick(): Promise<void> {
  openSheet()
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.jpg')], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
  await flush()
  await flush()
}

describe('ItemPhoto', () => {
  it('offers the camera and the gallery, and saves both sizes of what was picked', async () => {
    await mount()
    expect(host.querySelector('button')?.textContent).toBe('ضيف صورة')
    openSheet()
    const inputs = [...host.querySelectorAll('input[type=file]')]
    expect(inputs.map((i) => i.getAttribute('capture'))).toEqual(['environment', null])
    await pick()
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith('SCR-01', PAIR)
    expect(host.querySelector('[role=alert]')).toBeNull()
  })

  it('says why when the file is no photo, or the server refuses it', async () => {
    mocks.shrink.mockRejectedValueOnce(new PhotoError('مش مفهومة'))
    await mount()
    await pick()
    expect(host.querySelector('[role=alert]')?.textContent).toBe('مش مفهومة')
    expect(mocks.save).not.toHaveBeenCalled()
    mocks.save.mockRejectedValueOnce(new Error('denied'))
    await pick()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('السيرفر رفض')
  })

  it('shows the small photo until the large one is read, and still shows it when it cannot be', async () => {
    mocks.photos = new Map([['SCR-01', { itemCode: 'SCR-01', small: PAIR.small, version: 'v2' }]])
    mocks.large.mockResolvedValueOnce(null)
    await mount()
    const src = () => host.querySelector('[data-testid=item-photo]')?.getAttribute('src')
    expect(src()).toBe(PAIR.small)
    act(() => root.render(null))
    await mount()
    expect(src()).toBe(PAIR.large)
    expect(mocks.large).toHaveBeenLastCalledWith('SCR-01', 'v2')
  })

  it('tells of a refusal that comes after the wait', async () => {
    let refuse: (e: Error) => void = () => undefined
    mocks.save.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
    await mount()
    await pick()
    await act(() => new Promise((r) => setTimeout(r, 900)))
    expect(host.querySelector('[role=alert]')).toBeNull()
    refuse(new Error('denied'))
    await flush()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('السيرفر رفض')
  })

  it('takes no photo while the rules refuse them, and says why', async () => {
    mocks.denied = true
    await mount()
    expect(host.querySelector('button')?.disabled).toBe(true)
    expect(host.textContent).toContain('الصور هتشتغل بعد')
  })

  it('takes no new photo over one that is there while the rules refuse them', async () => {
    mocks.denied = true
    mocks.photos = new Map([['SCR-01', { itemCode: 'SCR-01', small: PAIR.small, version: 'v2' }]])
    await mount()
    openSheet()
    expect(host.querySelectorAll('input:disabled')).toHaveLength(2)
  })

  it('keeps the focus on the tile while a first photo is being saved', async () => {
    mocks.shrink.mockReturnValueOnce(new Promise(() => undefined))
    await mount()
    const tile = host.querySelector('button')!
    tile.focus()
    await pick()
    expect(document.activeElement).toBe(tile)
    expect(tile.getAttribute('aria-disabled')).toBe('true')
    openSheet()
    expect(host.querySelector('[role=dialog] input[type=file]:not(:disabled)')).toBeNull()
  })

  it('removes a photo only after asking', async () => {
    mocks.photos = new Map([['SCR-01', { itemCode: 'SCR-01', small: PAIR.small, version: 'v2' }]])
    await mount()
    click(host.querySelector('button'))
    click(buttonByText(host, 'امسح الصورة'))
    expect(mocks.remove).not.toHaveBeenCalled()
    click(buttonByText(host, 'أيوه، امسحها'))
    await flush()
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith('SCR-01')
  })
})
