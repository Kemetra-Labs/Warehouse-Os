// Reads what a published build needs from Firebase itself, so that no setting has to be typed or
// stored on GitHub. Run by .github/workflows/publish.yml, with PROJECT_ID and GOOGLE_ACCESS_TOKEN:
//   app    the public web settings, as the step output `env`
//   owner  the owner's UID, into .env.local for render-rules. Never printed: the log is public.
import { appendFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The custom claim that scripts/setup-publish.sh puts on the owner's account. */
const OWNER_CLAIM = 'warehouseOwner'

/** The UID of the one account marked as the owner. Anybody can sign in, so nothing is guessed. */
export function ownerUid(users) {
  const owners = users.filter((u) => {
    try {
      return JSON.parse(u.customAttributes || '{}')[OWNER_CLAIM] === true
    } catch {
      return false
    }
  })
  if (owners.length !== 1) {
    throw new Error(
      `${owners.length} accounts are marked as the owner, expected 1. Run scripts/setup-publish.sh.`,
    )
  }
  return owners[0].localId
}

/** The first web app that is not deleted. The setup makes one when there is none. */
export function webAppId(apps) {
  const app = apps.find((a) => (a.state ?? 'ACTIVE') === 'ACTIVE')
  if (!app) throw new Error('The Firebase project has no web app. Run scripts/setup-publish.sh.')
  return app.appId
}

export function appEnv(config) {
  const values = {
    VITE_FIREBASE_API_KEY: config.apiKey,
    VITE_FIREBASE_AUTH_DOMAIN: config.authDomain,
    VITE_FIREBASE_PROJECT_ID: config.projectId,
    VITE_FIREBASE_APP_ID: config.appId,
    VITE_USE_EMULATORS: '0',
  }
  return Object.entries(values)
    .map(([key, value]) => line(key, value))
    .join('')
}

export function line(key, value) {
  if (typeof value !== 'string' || !/^[\w.:-]+$/.test(value)) {
    throw new Error(`${key} is missing or has unexpected characters.`)
  }
  return `${key}=${value}\n`
}

async function main() {
  const { PROJECT_ID: project, GOOGLE_ACCESS_TOKEN: token } = process.env
  if (!project || !token) throw new Error('PROJECT_ID and GOOGLE_ACCESS_TOKEN are needed.')

  const get = async (url) => {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${token}`, 'x-goog-user-project': project },
    })
    if (!res.ok) throw new Error(`${new URL(url).pathname} answered ${res.status}`)
    return res.json()
  }

  if (process.argv[2] === 'app') {
    const apps = `https://firebase.googleapis.com/v1beta1/projects/${project}/webApps`
    const id = webAppId((await get(`${apps}?pageSize=100`)).apps ?? [])
    const env = appEnv(await get(`${apps}/${id}/config`))
    appendFileSync(process.env.GITHUB_OUTPUT, `env<<END_OF_ENV\n${env}END_OF_ENV\n`)
    return
  }
  if (process.argv[2] !== 'owner') throw new Error('Say what to read: app or owner.')

  const users = []
  let next = ''
  do {
    const page = await get(
      `https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:batchGet?maxResults=1000` +
        (next ? `&nextPageToken=${encodeURIComponent(next)}` : ''),
    )
    users.push(...(page.users ?? []))
    // The last page repeats a token with no users behind it.
    next = page.users?.length ? (page.nextPageToken ?? '') : ''
  } while (next)
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  writeFileSync(resolve(root, '.env.local'), line('OWNER_UID', ownerUid(users)))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[ERROR] publish-config: ${err.message}`)
    process.exit(1)
  })
}
