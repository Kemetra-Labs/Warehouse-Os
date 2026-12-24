import { Link } from 'react-router'
import { Button } from '../ui/components/Button'
import { leaveTraining } from './mode'
import styles from './Training.module.css'

/** In the place of the sync pill: in training nothing is sent anywhere. */
export function TrainingBadge() {
  return (
    <Link to="/training" className={styles.badge} aria-label="وضع التدريب، افتح صفحته">
      تدريب
    </Link>
  )
}

export function TrainingBanner() {
  return (
    <aside className={styles.banner} aria-label="وضع التدريب">
      <p>إنت في وضع التدريب. كل البيانات دي وهمية، ومخزنك الحقيقي زي ما هو.</p>
      <Button onClick={() => leaveTraining()}>اخرج</Button>
    </aside>
  )
}
