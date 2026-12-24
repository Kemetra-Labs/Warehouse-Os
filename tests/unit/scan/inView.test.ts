import { expect, it } from 'vitest'
import { inView } from '../../../src/scan/inView'

// A portrait frame in a strip: only the rows from 540 to 740 of 1280 are on the screen.
const strip = { videoWidth: 720, videoHeight: 1280, clientWidth: 360, clientHeight: 100 }
const at = (rawValue: string, y: number, x = 260) => ({
  rawValue,
  format: 'code_128',
  boundingBox: { x, y, width: 200, height: 60 },
})
const names = (codes: ReturnType<typeof inView>) => codes.map((c) => c.rawValue)

it('drops the codes above and below the strip, and keeps one that is partly in it', () => {
  expect(names(inView([at('above', 300), at('edge', 700), at('below', 900)], strip))).toEqual([
    'edge',
  ])
})
it('puts the code nearest the middle first', () => {
  expect(names(inView([at('side', 610, 20), at('middle', 610)], strip))).toEqual(['middle', 'side'])
})
it('keeps every code when its place or the picture size is not known', () => {
  const bare = { rawValue: 'x', format: 'ean_13' }
  expect(inView([bare], strip)).toHaveLength(1)
  expect(inView([at('above', 0)], { ...strip, videoWidth: 0, videoHeight: 0 })).toHaveLength(1)
})
