import type { RecordKind } from '../../domain/documents'

/** Drawn 24 px stroke icons: in, out, counted, sent back, lent, settled, from the workbook. */
export const DOCUMENT_ICONS: Readonly<Record<RecordKind, string>> = {
  receipt: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  issue: 'M12 20V8M6 14l6-6 6 6M4 4h16',
  count: 'M5 4h14v16H5zM8 12l3 3 5-6',
  return: 'M9 7 4 12l5 5M4 12h11a5 5 0 0 1 5 5v2',
  loan: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  adjust: 'M12 5v8M8 9h8M8 18h8',
  import: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
}
