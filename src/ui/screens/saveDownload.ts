import { XLSX_TYPE, type XlsxFile } from '../../excel/bytes'
import { isTraining } from '../../training/mode'

/** The part of the File System Access API used here; TypeScript's DOM types lack the picker. */
interface SaveFilePicker {
  showSaveFilePicker?: (options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle>
}

/** Whether this browser lets a person choose where a file goes (a flash drive, a cloud folder). */
export const canChoosePlace = (): boolean =>
  typeof (window as SaveFilePicker).showSaveFilePicker === 'function'

/**
 * Asks where to save, then builds the file and writes it there. The question comes first because
 * browsers only allow it right after a tap. False when the person closed the question.
 */
export async function saveXlsxTo(
  suggestedName: string,
  build: () => Promise<XlsxFile>,
): Promise<boolean> {
  const picker = window as SaveFilePicker
  if (!picker.showSaveFilePicker) throw new Error('This browser cannot choose a place to save')
  let handle: FileSystemFileHandle
  try {
    handle = await picker.showSaveFilePicker({
      suggestedName,
      types: [{ description: 'Excel', accept: { [XLSX_TYPE]: ['.xlsx'] } }],
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false
    throw error
  }
  const file = await build()
  const out = await handle.createWritable()
  try {
    await out.write(file.bytes.slice())
    await out.close()
  } catch (error) {
    // Drops the half-written copy; a file that was there before stays as it was.
    await out.abort().catch(() => undefined)
    throw error
  }
  return true
}

/** Hands what an address holds (a `data:` or `blob:` one) to the browser as a download. */
export function saveDataUrl(url: string, fileName: string): void {
  const link = document.createElement('a')
  link.href = url
  const name = fileName.replace(/[\\/:*?"<>|]/g, '-')
  link.download = isTraining() ? `تدريب-${name}` : name
  document.body.append(link)
  link.click()
  link.remove()
}

/** Hands an `.xlsx` to the browser as a download (no network, works offline). */
export function saveXlsx(file: XlsxFile): void {
  const url = URL.createObjectURL(new Blob([file.bytes.slice()], { type: XLSX_TYPE }))
  saveDataUrl(url, file.fileName)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
