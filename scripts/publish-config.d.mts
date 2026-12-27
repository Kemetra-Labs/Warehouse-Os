export interface AuthAccount {
  readonly localId: string
  readonly customAttributes?: string
}

export function ownerUid(users: readonly AuthAccount[]): string
export function webAppId(apps: readonly { appId: string; state?: string }[]): string
export function envFile(config: Readonly<Record<string, string>>, uid: string): string
