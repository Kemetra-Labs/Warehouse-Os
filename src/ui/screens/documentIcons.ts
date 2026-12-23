import type { DocumentKind } from '../../domain/documents'

/** Drawn 24 px stroke icons: in, out, counted, sent back. */
export const DOCUMENT_ICONS: Readonly<Record<DocumentKind, string>> = {
  receipt: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  issue: 'M12 20V8M6 14l6-6 6 6M4 4h16',
  count: 'M5 4h14v16H5zM8 12l3 3 5-6',
  return: 'M9 7 4 12l5 5M4 12h11a5 5 0 0 1 5 5v2',
}
