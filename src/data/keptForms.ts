import type { z } from 'zod'
import { deviceStorage } from '../training/mode'

/**
 * What is typed in a form that has no draft of its own on the server (a return to a company, a
 * loan, an item's details), kept on this device until it is saved or wiped: a phone call, the back
 * button or a new version of the app must not take it.
 */
const PREFIX = 'warehouse.form.v1:'

/** A form nobody came back to for this long is let go. */
const KEEP_MS = 60 * 86_400_000

export interface KeptForm<T> {
  readonly form: T
  /** The day it was opened, `YYYY-MM-DD`. */
  readonly day: string
}

/** JSON has no NaN and would keep null: a price that is not a number would come back as no price. */
export const NOT_A_NUMBER = 'NaN'
const keepNaN = (_key: string, value: unknown): unknown =>
  Number.isNaN(value) ? NOT_A_NUMBER : value

export const formText = (form: unknown): string => JSON.stringify(form, keepNaN)

export function readKeptForm<T>(
  key: string,
  schema: z.ZodType<T>,
  storage: Storage | null = deviceStorage(),
  now: number = Date.now(),
): KeptForm<T> | null {
  try {
    const held: unknown = JSON.parse(storage?.getItem(PREFIX + key) ?? 'null')
    const { at, day, form } = (held ?? {}) as { at?: unknown; day?: unknown; form?: unknown }
    if (typeof at !== 'number' || typeof day !== 'string' || at < now - KEEP_MS) return null
    const parsed = schema.safeParse(form)
    return parsed.success ? { form: parsed.data, day } : null
  } catch {
    return null
  }
}

/** What is kept under the key now, as written: how a screen tells its own copy from another tab's. */
export function keptText(key: string, storage: Storage | null = deviceStorage()): string | null {
  try {
    return storage?.getItem(PREFIX + key) ?? null
  } catch {
    return null
  }
}

/** Returns what was written, for `dropForm`; null when it could not be kept. */
export function keepForm(
  key: string,
  { form, day }: KeptForm<unknown>,
  storage: Storage | null = deviceStorage(),
  now: number = Date.now(),
): string | null {
  const text = `{"at":${now},"day":${JSON.stringify(day)},"form":${formText(form)}}`
  try {
    storage?.setItem(PREFIX + key, text)
    return text
  } catch {
    // Storage full or blocked: held for as long as the screen stays open.
    return null
  }
}

/** Drops the copy `written`, and leaves one that another tab has put in its place since. */
export function dropForm(
  key: string,
  written: string | null,
  storage: Storage | null = deviceStorage(),
): void {
  try {
    if (written !== null && storage?.getItem(PREFIX + key) === written) {
      storage.removeItem(PREFIX + key)
    }
  } catch {
    // Nothing could have been kept either.
  }
}
