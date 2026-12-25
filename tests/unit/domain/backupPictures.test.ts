import { describe, expect, it } from 'vitest'
import { backupPictures, pictureIdOf } from '../../../src/domain/backupPictures'

const page = (id: string, receiptId: string, at: number, fileId = id) => ({
  id,
  receiptId,
  fileId,
  at,
})
const receipt = (id: string, supplier: string, invoiceNo: string) => ({ id, supplier, invoiceNo })

describe('backupPictures', () => {
  it('names each picture by its company, invoice and page, and ends with its id', () => {
    const list = backupPictures(
      [page('p2', 'r1', 20), page('p1', 'r1', 10)],
      [receipt('r1', 'إيجي فيكس', 'A/77')],
    )
    expect(list).toEqual([
      { fileId: 'p1', fileName: 'إيجي فيكس فاتورة A-77 ورقة 1 p1.jpg' },
      { fileId: 'p2', fileName: 'إيجي فيكس فاتورة A-77 ورقة 2 p2.jpg' },
    ])
  })

  it('lists a picture that a corrected copy borrows once', () => {
    const list = backupPictures(
      [page('p1', 'r1', 10), page('c1', 'r2', 10, 'p1')],
      [receipt('r1', 'شركة', '7'), receipt('r2', 'شركة', '7')],
    )
    expect(list.map((p) => p.fileId)).toEqual(['p1'])
  })

  it('keeps a picture whose receipt is not known, and cuts a long name', () => {
    const [orphan] = backupPictures([page('p1', 'gone', 1)], [])
    expect(orphan?.fileName).toBe('فاتورة ورقة 1 p1.jpg')
    const [long] = backupPictures([page('p1', 'r1', 1)], [receipt('r1', 'ش'.repeat(300), '7')])
    expect(long!.fileName.length).toBeLessThan(100)
    expect(pictureIdOf(long!.fileName)).toBe('p1')
  })
})

describe('pictureIdOf', () => {
  it('reads the id back from the name, and nothing from other files', () => {
    expect(pictureIdOf('إيجي فيكس فاتورة A-77 ورقة 1 0b6e-41.jpg')).toBe('0b6e-41')
    expect(pictureIdOf('0b6e-41.jpg')).toBe('0b6e-41')
    expect(pictureIdOf('Thumbs.db')).toBeNull()
  })
})
