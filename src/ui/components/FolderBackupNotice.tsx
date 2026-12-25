import { useState } from 'react'
import { useBackupFolder } from '../../app/BackupFolderProvider'
import { Bdi } from './Bdi'
import { Button } from './Button'
import styles from './BackupReminder.module.css'

/** On the home screen, only when the backup in the folder needs the person. */
export function FolderBackupNotice() {
  const folder = useBackupFolder()
  const [refused, setRefused] = useState(false)
  if (folder.state === 'ask') {
    return (
      <div className={styles.banner} data-testid="folder-notice">
        <p className={styles.text}>
          النسخة التلقائية واقفة: المتصفح محتاج إذنك عشان يحفظ في فولدر <Bdi>{folder.name}</Bdi>. لو
          سألك، اختار «السماح في كل زيارة» عشان ما يسألش تاني.
          {refused ? ' الإذن ما اتقبلش. جرّب تاني.' : ''}
        </p>
        <Button onClick={() => void folder.allow().catch(() => setRefused(true))}>
          اسمح بالحفظ
        </Button>
      </div>
    )
  }
  if (folder.state !== 'missing' && folder.state !== 'failed') return null
  return (
    <div className={styles.banner} role="alert" data-testid="folder-notice">
      <p className={styles.text}>
        النسخة التلقائية ما اتحفظتش في فولدر <Bdi>{folder.name}</Bdi>.{' '}
        {folder.state === 'missing'
          ? 'الفولدر مش موجود: لو على فلاشة وصّلها، ولو اتنقل اختاره من جديد من «التصدير والطباعة».'
          : 'اتأكد إن فيه مساحة وإن الملف مش مفتوح في الإكسيل.'}
      </p>
      <Button onClick={folder.saveNow}>جرّب تاني</Button>
    </div>
  )
}
