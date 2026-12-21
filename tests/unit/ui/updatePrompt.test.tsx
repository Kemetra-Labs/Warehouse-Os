import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UpdateSnackbar } from '../../../src/app/UpdateSnackbar'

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

describe('UpdateSnackbar', () => {
  it('is a status snackbar with no inline style, and reloads only when asked', () => {
    const onReload = vi.fn()
    act(() => root.render(<UpdateSnackbar onReload={onReload} />))
    const bar = host.querySelector('[role="status"]')
    expect(bar?.textContent).toContain('فيه نسخة جديدة')
    expect(host.querySelector('[style]')).toBeNull()
    expect(onReload).not.toHaveBeenCalled()
    act(() => host.querySelector('button')?.click())
    expect(onReload).toHaveBeenCalledOnce()
  })
})
