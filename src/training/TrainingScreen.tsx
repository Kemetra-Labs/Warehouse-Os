import { useState } from 'react'
import { Link } from 'react-router'
import { syncStore, useSyncState } from '../data/sync'
import { Button } from '../ui/components/Button'
import { usePageBar } from '../ui/components/PageBar'
import { isTraining, leaveTraining, startTraining } from './mode'
import styles from './Training.module.css'

export const NO_STORAGE = 'المتصفح مش سامح بالتخزين، فالتدريب مش هيشتغل هنا.'

function Start() {
  const [failed, setFailed] = useState(false)
  useSyncState()
  const waiting = syncStore.pendingCount() > 0
  return (
    <>
      <p className={styles.text}>
        مخزن وهمي بأصناف وشركات ومناديب مش حقيقيين. جرّب فيه الاستلام والصرف والمرتجع والجرد
        والطباعة براحتك: مفيش حاجة منه بتتبعت، ولا بتلمس رصيدك.
      </p>
      <p className={styles.text}>
        طول ما إنت في التدريب هتلاقي إطار أصفر حوالين الشاشة وكلمة «تدريب» فوق. لما تخرج أو تقفل
        البرنامج، كل اللي عملته في التدريب بيتمسح.
      </p>
      {waiting ? (
        <p className={styles.note} role="status">
          فيه شغل حقيقي لسه ما اتبعتش. هو محفوظ على الجهاز، بس مش هيتبعت لحد ما تخرج من التدريب.
        </p>
      ) : null}
      {failed ? (
        <p className={styles.note} role="alert">
          {NO_STORAGE}
        </p>
      ) : null}
      <Button variant="primary" size="main" onClick={() => setFailed(!startTraining())}>
        ابدأ التدريب
      </Button>
    </>
  )
}

function Practice() {
  return (
    <>
      <p className={styles.text}>جرّب الخطوات دي بالترتيب. كلها على البيانات الوهمية:</p>
      <ol className={styles.steps}>
        <li>
          <Link to="/receive">استلم طلبية</Link> من «شركة التدريب الأولى». اكتب TRN-04 في البحث، أو
          صوّر باركود من <Link to="/reports/cards">كروت الأصناف</Link>، وبعدين اعتمد.
        </li>
        <li>
          <Link to="/issue">اصرف لمندوب</Link>: اطلب TRN-08، ده نافد، فالبرنامج هيعرض عليك بديل.
        </li>
        <li>
          افتح الإذن من <Link to="/documents">المستندات</Link> واطبعه. الورقة هيبقى مكتوب عليها
          «تدريب».
        </li>
        <li>الغي الإذن اللي عملته، وشوف الرصيد رجع إزاي.</li>
        <li>
          اعمل <Link to="/count">جرد</Link> وغيّر كمية صنف، وشوف محضر الجرد.
        </li>
      </ol>
      <div className={styles.actions}>
        <Button variant="primary" size="main" onClick={() => leaveTraining()}>
          اخرج من التدريب
        </Button>
        <Button onClick={() => startTraining()}>امسح وابدأ من الأول</Button>
      </div>
    </>
  )
}

/** The route `/training`: the way in from the real store, and what to try once inside. */
export function TrainingScreen() {
  usePageBar('وضع التدريب')
  return (
    <section data-column="form" className={styles.screen} aria-labelledby="training-title">
      <h1 data-page-title id="training-title" className={styles.title}>
        وضع التدريب
      </h1>
      {isTraining() ? <Practice /> : <Start />}
    </section>
  )
}
