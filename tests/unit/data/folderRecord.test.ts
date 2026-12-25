import { IDBFactory } from 'fake-indexeddb'
import { expect, it } from 'vitest'
import { createFolderRecords } from '../../../src/data/folderRecord'

it('remembers the folder for the next time the app opens, until it is let go', async () => {
  const factory = new IDBFactory()
  const dir = { name: 'نسخ' } as FileSystemDirectoryHandle
  const record = { dir, last: { file: 'f.xlsx', entries: 3 }, savedAt: 5 }
  expect(await createFolderRecords(factory).read()).toBeNull()
  await createFolderRecords(factory).write(record)
  expect(await createFolderRecords(factory).read()).toEqual(record)
  await createFolderRecords(factory).clear()
  expect(await createFolderRecords(factory).read()).toBeNull()
})
