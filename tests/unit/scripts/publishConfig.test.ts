import { describe, expect, it } from 'vitest'
import { envFile, ownerUid, webAppId } from '../../../scripts/publish-config.mjs'

const owner = { localId: 'o1', customAttributes: '{"warehouseOwner":true}' }

describe('ownerUid', () => {
  it('takes the marked account, whoever else signed in', () => {
    expect(ownerUid([{ localId: 'x' }, owner, { localId: 'y', customAttributes: '{}' }])).toBe('o1')
  })
  it('never guesses, even when there is one account only', () => {
    expect(() => ownerUid([{ localId: 'x' }])).toThrow('0 accounts')
    expect(() => ownerUid([{ localId: 'x', customAttributes: 'broken' }])).toThrow('0 accounts')
    expect(() => ownerUid([owner, { ...owner, localId: 'o2' }])).toThrow('2 accounts')
  })
})

describe('webAppId', () => {
  it('skips deleted apps', () => {
    expect(webAppId([{ appId: 'a', state: 'DELETED' }, { appId: 'b' }])).toBe('b')
    expect(() => webAppId([])).toThrow('no web app')
  })
})

describe('envFile', () => {
  const config = {
    apiKey: 'AIza-k_1',
    authDomain: 'p.firebaseapp.com',
    projectId: 'p',
    appId: '1:2:web:3',
  }
  it('points the build at the real Firebase', () => {
    expect(envFile(config, 'o1').split('\n')).toEqual([
      'VITE_FIREBASE_API_KEY=AIza-k_1',
      'VITE_FIREBASE_AUTH_DOMAIN=p.firebaseapp.com',
      'VITE_FIREBASE_PROJECT_ID=p',
      'VITE_FIREBASE_APP_ID=1:2:web:3',
      'VITE_USE_EMULATORS=0',
      'OWNER_UID=o1',
      '',
    ])
  })
  it('refuses a missing or odd value', () => {
    expect(() => envFile({ ...config, apiKey: '' }, 'o1')).toThrow('VITE_FIREBASE_API_KEY')
    expect(() => envFile(config, 'a\nb')).toThrow('OWNER_UID')
  })
})
