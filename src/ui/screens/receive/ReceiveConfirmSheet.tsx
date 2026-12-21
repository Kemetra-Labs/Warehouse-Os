import { formatMoney } from '../../../domain/money'
import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/Button'
import styles from './ReceiveConfirmSheet.module.css'

export interface ReceiveConfirmSheetProps {
  readonly open: boolean
  readonly lines: number
  readonly pieces: number
  readonly valueMinor: number
  /** The post is on its way: the confirm button stays put but cannot be pressed again. */
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onClose: () => void
}

/**
 * Posting cannot be undone (only cancelled by a reversing receipt), so اعتماد asks once more and
 * says what will be posted: lines, pieces and value. The violet button inside is the only one
 * that posts; its words never change.
 */
export function ReceiveConfirmSheet(props: ReceiveConfirmSheetProps) {
  return (
    <BottomSheet open={props.open} title="تعتمد الإذن؟" onClose={props.onClose}>
      <div className={styles.body} data-testid="confirm-post">
        <dl className={styles.stats}>
          <div>
            <dt>سطور</dt>
            <dd>{props.lines}</dd>
          </div>
          <div>
            <dt>قطعة</dt>
            <dd>{props.pieces}</dd>
          </div>
          <div>
            <dt>جنيه</dt>
            <dd>{formatMoney(props.valueMinor)}</dd>
          </div>
        </dl>
        <p className={styles.warn}>
          بعد الاعتماد الأرصدة هتتحدّث ومفيش تعديل. لو طلع فيه غلط، الإذن بيتلغي بحركة عكسية.
        </p>
        <Button variant="seal" size="main" disabled={props.busy} onClick={props.onConfirm}>
          أيوه، اعتمد الإذن
        </Button>
        <Button onClick={props.onClose} disabled={props.busy}>
          لأ، ارجع للمراجعة
        </Button>
      </div>
    </BottomSheet>
  )
}
