import { expect, it } from 'vitest'
import { code128Modules } from '../../../src/domain/code128'
import { classify } from '../../../src/domain/search'
import { parseVoucherCode, readVoucherCode, voucherCode } from '../../../src/domain/voucherCode'

const ID = '3f2b8c1e-9d47-4a55-8a0e-5b7f6c2d1e90'

it('never changes: the papers already printed must keep finding their documents', () => {
  expect(voucherCode(ID)).toBe('W-WFHE7V6F')
  expect(voucherCode(`sr-${ID}`)).not.toBe(voucherCode(ID))
})

it('gives thousands of documents a code each, short enough for a phone to read', () => {
  const codes = new Set(Array.from({ length: 20_000 }, (_, i) => voucherCode(`ln-${i}-${ID}`)))
  expect(codes.size).toBe(20_000)
  for (const code of [...codes].slice(0, 500)) expect(code).toMatch(/^W-[0-9A-HJKMNP-TV-Z]{8}$/)
  expect(code128Modules(voucherCode(ID))).toHaveLength(145)
})

it('is read as typed by hand: small letters, no dash, Arabic digits, O for 0', () => {
  expect(parseVoucherCode('W-01AB2C3D')).toBe('W-01AB2C3D')
  expect(parseVoucherCode(' w o1ab 2c3d ')).toBe('W-01AB2C3D')
  expect(parseVoucherCode('٠١AB٢C٣D')).toBe('W-01AB2C3D')
  expect(parseVoucherCode('oIab2c3d')).toBe('W-01AB2C3D')
})

it('is not any other code of the store', () => {
  for (const other of ['', 'NAL-04', '6221234567890', 'W-123', 'W-0123456U', 'مسمار'])
    expect(parseVoucherCode(other)).toBeNull()
  expect(classify(voucherCode(ID)).kind).toBe('name')
  // Eight digits typed may be a code; read by the camera without its W they are a box's EAN-8.
  expect(parseVoucherCode('96385074')).toBe('W-96385074')
  expect(readVoucherCode('96385074')).toBeNull()
  expect(readVoucherCode(voucherCode(ID))).toBe(voucherCode(ID))
})
