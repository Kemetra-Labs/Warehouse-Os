import { usePageBar } from '../ui/components/PageBar'
import styles from './Training.module.css'

/** Stands where a job is that only means something on the real store. */
export function NotInTraining(
  props: { readonly title: string } | { readonly title?: undefined; readonly what: string },
) {
  if (props.title === undefined) {
    return <p className={styles.note}>{props.what}: مش متاحين في التدريب، عشان بياناته وهمية.</p>
  }
  return <Page title={props.title} />
}

function Page({ title }: { readonly title: string }) {
  usePageBar(title)
  return (
    <section className={styles.screen} aria-labelledby="not-in-training">
      <h1 data-page-title id="not-in-training" className={styles.title}>
        {title}
      </h1>
      <p className={styles.note}>مش متاح في التدريب، عشان بياناته وهمية. اخرج من التدريب الأول.</p>
    </section>
  )
}
