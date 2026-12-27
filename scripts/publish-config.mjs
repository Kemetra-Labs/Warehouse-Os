// Writes .env.local for a published build from what Firebase itself knows, so that no setting has
// to be typed or stored on GitHub. Run by .github/workflows/publish.yml.
// Needs PROJECT_ID and GOOGLE_ACCESS_TOKEN. Never prints the owner's UID: the log is public.
import { writeFileSync } from 'node:fs'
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

export function envFile(config, uid) {
  const values = {
    VITE_FIREBASE_API_KEY: config.apiKey,
    VITE_FIREBASE_AUTH_DOMAIN: config.authDomain,
    VITE_FIREBASE_PROJECT_ID: config.projectId,
    VITE_FIREBASE_APP_ID: config.appId,
    VITE_USE_EMULATORS: '0',
    OWNER_UID: uid,
  }
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== 'string' || !/^[\w.:-]+$/.test(value)) {
      throw new Error(`${key} is missing or has unexpected characters.`)
    }
  }
  return Object.entries(values)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('')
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

  const apps = `https://firebase.googleapis.com/v1beta1/projects/${project}/webApps`
  const id = webAppId((await get(`${apps}?pageSize=100`)).apps ?? [])
  const config = await get(`${apps}/${id}/config`)

  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  writeFileSync(resolve(root, '.env.local'), envFile(config, ownerUid(users)))
  console.log('[OK] .env.local written')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[ERROR] publish-config: ${err.message}`)
    process.exit(1)
  })
}
