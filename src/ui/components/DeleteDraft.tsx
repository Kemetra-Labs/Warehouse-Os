import { useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { Button } from './Button'
import styles from './DeleteDraft.module.css'

export interface DeleteDraftProps {
  /** The sheet's question: "تمسح دفعة 12؟". */
  readonly title: string
  readonly onDelete: () => void
}

/** The way out of a draft opened by mistake: a quiet line under the work, then a sheet that asks. */
export function DeleteDraft({ title, onDelete }: DeleteDraftProps) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button type="button" className={styles.link} onClick={() => setAsking(true)}>
        امسح المسودة دي
      </button>
      <BottomSheet open={asking} title={title} onClose={() => setAsking(false)}>
        <div className={styles.confirm}>
          <p>كل اللي اتكتب فيها هيتمسح ومش هيرجع. الأرصدة مش هتتغير.</p>
          <Button variant="danger" onClick={onDelete}>
            أيوه، امسحها
          </Button>
          <Button onClick={() => setAsking(false)}>لأ، سيبها</Button>
        </div>
      </BottomSheet>
    </>
  )
}
