export interface AuthAccount {
  readonly localId: string
  readonly customAttributes?: string
}

export function ownerUid(users: readonly AuthAccount[]): string
export function webAppId(apps: readonly { appId: string; state?: string }[]): string
export function appEnv(config: Readonly<Record<string, string>>): string
export function line(key: string, value: string): string
