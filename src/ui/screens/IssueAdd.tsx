import type { RefObject } from 'react'
import type { Item } from '../../domain/types'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { SearchBox } from '../components/SearchBox'
import styles from './IssueAdd.module.css'
import type { IssueRequestFlow } from './useIssueRequest'

export interface IssueAddProps {
  readonly inputRef?: RefObject<HTMLInputElement | null>
  readonly items: readonly Item[]
  readonly flow: IssueRequestFlow
  /** Shown beside each suggestion, so an item that is out is seen before it is picked. */
  readonly balanceOf?: (itemCode: string) => number
}

/** Search for an item: it goes on the batch at once with one piece, and its card counts the rest. */
export function IssueAdd({ items, flow, balanceOf, inputRef }: IssueAddProps) {
  return (
    <div className={styles.add}>
      <SearchBox
        clearOnSubmit
        onResolve={flow.onSearch}
        onTextChange={flow.onSearchText}
        suggestFrom={items}
        onPickItem={flow.pick}
        balanceOf={balanceOf}
        inputRef={inputRef}
      />
      {flow.notice ? (
        <p className={styles.notice} role="status" data-testid="notice">
          {flow.notice}
        </p>
      ) : null}
      <ItemPickerSheet
        open={flow.choices !== null}
        title="اختار الصنف"
        note="الرقم ده يطابق أكتر من صنف. اختار الصنف الصح."
        items={items}
        candidates={flow.choices ?? []}
        onPick={(item) => {
          flow.closeChoices()
          flow.pick(item)
        }}
        onClose={flow.closeChoices}
      />
    </div>
  )
}
