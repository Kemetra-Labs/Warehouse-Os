import { Component, type ReactNode } from 'react'
import { Button } from '../ui/components/Button'
import styles from './ScreenBoundary.module.css'

interface Props {
  readonly children: ReactNode
  /** A new value (the address) clears the failure: moving to another screen starts clean. */
  readonly resetKey: string
}

interface State {
  readonly failed: boolean
}

/**
 * One screen that fails (its code did not download, or it met a document it cannot draw) never
 * takes the app with it: the station bar, the sync state and the navigation stay. Moving to
 * another screen clears it.
 */
export class ScreenBoundary extends Component<Props, State> {
  override state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  override componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <section className={styles.box} role="alert">
        <h1 className={styles.title}>الشاشة دي ما فتحتش</h1>
        <p className={styles.text}>
          شغلك المحفوظ موجود. لو النت ضعيف استنى لحظة وجرّب تاني، أو ارجع للرئيسية.
        </p>
        {/* A full load, not a re-render: a chunk that failed to download stays failed in memory. */}
        <Button variant="primary" onClick={() => window.location.reload()}>
          جرّب تاني
        </Button>
        <Button onClick={() => window.location.assign('/')}>الرئيسية</Button>
      </section>
    )
  }
}
