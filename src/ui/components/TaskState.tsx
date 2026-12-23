import { createContext, type ReactNode } from 'react'

export interface TaskState {
  /** The sync pill, for the bar to show in place of "اتحفظت". */
  readonly pill: ReactNode
  /** Nothing to tell the user: what is typed is kept, and it is being sent or was sent. */
  readonly calm: boolean
}

/**
 * On a phone a task takes the whole screen: the station bar goes, and the task's own bar says the
 * one state that matters. Null on a wide screen, where the station bar stays.
 */
export const TaskStateContext = createContext<TaskState | null>(null)
