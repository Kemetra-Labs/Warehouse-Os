# Publishing

`main` goes live from GitHub, with no laptop and no stored key: Actions → **Publish** → Run workflow.

- **check** (the default) signs in, builds, compiles the rules on Google's side and changes nothing
  that anybody sees.
- **publish** puts the site and the Firestore rules live, then opens the site to make sure.

Merging does not publish.

## Setup, once

1. Sign in to [Google Cloud Shell](https://shell.cloud.google.com/?show=terminal) with the Google
   account that owns the Firebase project. A phone is enough.
2. Run:

   ```
   curl -fsSL https://raw.githubusercontent.com/Kemetra-Labs/Warehouse-Os/main/scripts/setup-publish.sh | bash
   ```

   With no Firebase project yet, end it with `bash -s -- new` instead of `bash`. That makes one on the
   free plan, with no bank card.

3. Put the project id, its number and the site it prints in `PROJECT_ID`, `PROJECT_NUMBER` and
   `SITE` at the top of `.github/workflows/publish.yml`. None is a secret.

To move the store to another Google account, run it again with `CHANGE_OWNER=1 bash`, then publish.

## Why it is safe in a public repository

- Google gives a one-hour pass only to `publish.yml`, on `main`, of this repository id, started by
  hand. A pull request or a fork gets none. Only people with write access can start it.
- The owner is the one account the setup marked (the claim `warehouseOwner`), never a guess from who
  signed in. The UID is not printed: Actions logs are public.
- The Firebase settings are read from the project at build time. The build itself runs in a job that
  cannot ask Google for a pass.

`npm run deploy` from a laptop still works, with `.env.local` filled in.
