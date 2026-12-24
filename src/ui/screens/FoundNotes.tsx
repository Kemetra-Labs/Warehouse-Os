import type { DocumentNote } from '../../domain/documents'
import styles from './Documents.module.css'

/** Why a search found this paper, when nothing else on its line says so. */
export function FoundNotes({ notes }: { readonly notes: readonly DocumentNote[] }) {
  return notes.map((n) => (
    <span key={`${n.label}|${n.text}`} className={styles.found} data-testid="found-note">
      {n.label}: <bdi>{n.text}</bdi>
    </span>
  ))
}
