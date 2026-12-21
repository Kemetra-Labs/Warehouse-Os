import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLeave } from '../../../src/ui/screens/useLeave'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const navigate = vi.fn()
vi.mock('react-router', () => ({ useNavigate: () => navigate }))

let host: HTMLDivElement
let root: Root
/** Renders the ✕ the way a task screen does. */
function Probe({ posted }: { readonly posted: boolean }) {
  const leave = useLeave(posted)
  return (
    <button type="button" onClick={leave}>
      ✕
    </button>
  )
}

beforeEach(() => {
  navigate.mockReset()
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  window.history.replaceState(null, '')
})

const run = (posted: boolean, idx: number | null) => {
  window.history.replaceState(idx === null ? null : { idx }, '')
  act(() => root.render(<Probe posted={posted} />))
  act(() => host.querySelector('button')?.click())
}

describe('useLeave', () => {
  it('goes back from a document opened already posted (the list stays as it was)', () => {
    run(true, 3)
    expect(navigate).toHaveBeenCalledWith(-1)
  })

  it('goes home from a posted document opened with nothing behind it', () => {
    run(true, 0)
    expect(navigate).toHaveBeenCalledWith('/')
    run(true, null)
    expect(navigate).toHaveBeenLastCalledWith('/')
  })

  it('goes home from a document being worked on', () => {
    run(false, 3)
    expect(navigate).toHaveBeenCalledWith('/')
  })
})
