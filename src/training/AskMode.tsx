import { useState } from 'react'
import { Button } from '../ui/components/Button'
import { StatusScreen } from '../ui/screens/StatusScreen'
import { leaveTraining, startTraining } from './mode'
import { NO_STORAGE } from './TrainingScreen'

/**
 * The app was closed in training. Opening the real store without a word would put practice into it,
 * and opening training would lose real work: so the person says which.
 */
export function AskMode() {
  const [failed, setFailed] = useState(false)
  return (
    <StatusScreen
      title="تفتح إيه؟"
      message="آخر مرة سبت البرنامج وهو في وضع التدريب. اختار قبل ما تكمّل."
    >
      <Button variant="primary" size="main" onClick={() => leaveTraining()}>
        المخزن الحقيقي
      </Button>
      <Button onClick={() => setFailed(!startTraining())}>تدريب من الأول</Button>
      {failed ? <p role="alert">{NO_STORAGE}</p> : null}
    </StatusScreen>
  )
}
