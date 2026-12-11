# SELENE Web

SELENE is a static-first learning atlas for open AI education. It indexes the upstream [SELENE notebooks](https://github.com/chrisvdweth/selene/tree/master/notebooks), publishes their reference reading pages, visualizes curated prerequisite paths, and directs learners to runnable standalone downloads and Colab notebooks.

## Local development

```bash
npm ci
npm run notebooks:sync
npm run dev
```

## Notebook synchronization

Notebook files come from `chrisvdweth/selene` on `master`; reading pages come from the same repository's published `gh-pages` exports. These branches are updated independently and their revisions are recorded separately.

```bash
npm run notebooks:fetch                 # resolve master to a pinned SHA and download originals
npm run notebooks:fetch -- --ref master # fetch an explicit ref
npm run notebooks:fetch -- --check      # inspect upstream without writing
npm run notebooks:render                # refresh reading artifacts and discovery data
npm run notebooks:sync                  # fetch, render, and update the health report
npm run sheet:fetch                     # fetch + validate the Google Sheet into src/data/sheet.json and src/data/sheet-snapshot.json
npm run sheet:fetch -- --check          # validate the live sheet without writing anything
npm run content:sync                    # notebooks:sync, then sheet:fetch (what the automation runs)
```

`src/data/notebook-provenance.json` records both resolved commits, checksums, and the original-to-standalone mapping. Reference media is copied from the pinned notebook commit into the release. Reference exports use MathJax and RequireJS from cdnjs, so their scripts and fonts require a connection to that service. Published exports contain upstream HTML and JavaScript and must be reviewed as trusted content. Commit `src/data/notebook-health.json` together with each synchronized snapshot so clean CI builds can reuse its checked results. `.cache/notebooks/` is disposable; generated HTML is committed and reviewed. A failed fetch preserves the previous snapshot.

Downloads and Colab use upstream `notebooks/standalone`. Colab URLs follow:

```text
https://githubtocolab.com/chrisvdweth/selene/blob/master/notebooks/standalone/<standalone>.ipynb
```

Topics without a valid standalone counterpart show an unavailable state, never a broken link.

## Checks

```bash
npm run check
npm test
npm run validate:content
npm run test:links
npm run build
SITE_URL=https://your-domain.example npm run verify:release
./.beryl/scripts/check.sh
```

`topics.csv` owns curated metadata and `prerequisites.csv` is the sole source of learning-path edges. Do not hand-edit generated topics, provenance, or rendered notebooks.

## Cloudflare Pages

Connect this repository to Cloudflare Pages with build command `npm run build` and output directory `dist`, production branch `master`. Set `SITE_URL` to the final HTTPS custom domain (or Pages URL). `_headers` provides security/cache headers and `_redirects` carries compatibility redirects. Every push to `master` deploys; the content sync workflow relies on this (see [Updating content](#updating-content)).

Set the shared admin password as the encrypted `ADMIN_PASSWORD` secret in Cloudflare Pages before using `/admin`. The Pages Function (`functions/admin/[[path]].ts`) protects `/admin` and `/admin/sync` with HTTP Basic authentication. Keep local values in an ignored `.dev.vars` file.

## Updating content

This section is for whoever manages the site. You do not need to install anything to update content: the update runs on GitHub, and Cloudflare Pages publishes the result.

### What a content sync does

The site's content comes from two places:

| Source | Where it lives | What the site takes from it |
| --- | --- | --- |
| Notebooks | GitHub repository [`chrisvdweth/selene`](https://github.com/chrisvdweth/selene/tree/master/notebooks), folder `notebooks/`, branch `master` | The notebook files, rendered into reading pages. Each sync uses the newest commit on `master` and records it in `src/data/notebook-provenance.json`. |
| Content sheet | A Google Sheet, published as JSON by a Google Apps Script web app | Notebook names, topics, which notebooks belong to which topic, and topic links. Saved as returned to `src/data/sheet.json` (the site reads names from it) and as a checked summary to `src/data/sheet-snapshot.json` (shown on `/admin`). |

A sync (the **Sync content** GitHub Actions workflow, `.github/workflows/sync-content.yml`) does this, in order:

1. Downloads the newest notebooks and renders them.
2. Downloads the Google Sheet and checks it (see [Sheet checks](#sheet-checks)). If the sheet has errors, the run stops here, nothing is changed, and the run shows as failed.
3. If nothing changed, it stops. Nothing is published.
4. Otherwise it runs every site check: content validation, link checks, type check, tests, the full build, and the release check.
5. **All checks pass:** it commits the new content directly to `master` with the message `chore(content): sync notebooks and sheet`. Cloudflare Pages sees the new commit and deploys it automatically.
6. **Any check fails** (or GitHub refuses the push): nothing is published. The workflow opens or updates a pull request named `chore(content): sync notebooks and sheet (needs review)` on branch `automation/content-sync`, and the run shows as failed. The live site keeps showing the previous content.

> **Current limitation.** A sync updates notebook and course names from the sheet (via `src/data/sheet.json`; known typos are corrected for display in `src/data/sheet-name-fixes.json`). The prerequisite links on the map still come from `src/data/prerequisites.csv`, so editing `TopicDependencies` in the sheet does not yet change the map. That switch is a separate, pending change. Notebook updates are visible on the site as soon as a sync is deployed.

### The Google Sheet

The Apps Script web app must return one JSON object with these four tabs. Column names are case sensitive. Row numbers in error messages are spreadsheet row numbers (the header is row 1).

| Tab | Columns | Rules |
| --- | --- | --- |
| `Notebooks` | `ID`, `NAME`, `TYPE` | `ID` is the notebook file name without `.ipynb` (for example `linear_regression_basics` for `linear_regression_basics.ipynb`). IDs are unique and contain only letters, digits, `_`, `.`, `-`. `NAME` is required. `TYPE` may be empty. |
| `Topics` | `ID`, `NAME`, `TYPE` | Same rules as `Notebooks`. A topic and a notebook may share an ID. |
| `TopicNotebooks` | `TOPIC`, `NOTEBOOK`, `POSITION` | `TOPIC` must be an ID from `Topics`, `NOTEBOOK` an ID from `Notebooks`. `POSITION` is a whole number from 0 that orders the notebooks inside a topic; each position is used once per topic. A notebook may appear in several topics. |
| `TopicDependencies` | `SOURCE`, `TARGET`, `TYPE` | `SOURCE` and `TARGET` are topic IDs. `TYPE` is exactly `SUBTOPIC` (`TARGET` is a subtopic of `SOURCE`; a topic may have several parents) or `PREREQUISITE` (`SOURCE` must be learned before `TARGET`). A topic cannot point to itself, and links of the same type cannot form a loop. |

#### Sheet checks

**Errors** stop the sync and keep the last good snapshot: a missing tab or column, an empty or duplicate ID, an ID with spaces or `.ipynb`, a reference to an ID that is not in `Notebooks` or `Topics`, a `POSITION` that is not a whole number or is used twice in one topic, an unknown `TYPE`, a duplicate link, a self-link, or a loop of `SUBTOPIC` or `PREREQUISITE` links.

**Warnings** do not stop the sync. They are printed in the run log, stored in the snapshot, and listed on `/admin` under "Show sheet warnings": a notebook that belongs to no topic, a topic with no notebooks and no subtopics, a topic with no links, a notebook that is in the sheet but not in the GitHub repository (or the other way round), and a possible typo where a word in `NAME` is one or two letters away from a word in the `ID` (for example `Desecent` in `gradient_descent_basics`). Extra spaces in cells are removed automatically and counted in a warning. Nothing else is corrected for you.

### One-time setup

Do these steps once. Each one says where to click.

#### 1. Publish the Apps Script and copy its `/exec` URL

1. Open the Google Sheet, then **Extensions > Apps Script**.
2. Click **Deploy > New deployment** (or **Deploy > Manage deployments** if one exists).
3. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**.
4. Click **Deploy** and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/<long id>/exec`.

Always use this `/exec` URL. Do not use a `https://script.googleusercontent.com/macros/echo?user_content_key=...` URL: that is a temporary address Google redirects to, and it can stop working. The sync follows Google's redirect from `/exec` automatically.

When you change the Apps Script code later, keep the same URL: **Deploy > Manage deployments**, click the pencil on the existing deployment, choose **Version: New version**, and click **Deploy**. Creating a new deployment instead gives you a new URL that you must configure again.

To check the URL, open it in a private browser window. You should see JSON text that starts with `{"Notebooks":[`. A Google sign-in page means "Who has access" is not set to **Anyone**.

#### 2. Tell the site which URL to use

Pick one place. The first one found wins:

1. **GitHub repository variable (recommended, no code change).** On GitHub, open this repository, then **Settings > Secrets and variables > Actions > Variables > New repository variable**. Name: `SELENE_SHEET_URL`. Value: the `/exec` URL. The sync workflow passes it to the fetch script.
2. **The file `src/data/sheet-source.json`** (`"url"`). Used when the variable above is not set, and by local runs.

On your own computer you can also run `SELENE_SHEET_URL=<url> npm run sheet:fetch`. The URL is not secret, but anyone with it can read the sheet's published data. Only the host name (for example `script.google.com`) is stored in the snapshot.

#### 3. Allow the workflow to publish

On GitHub, **Settings > Actions > General > Workflow permissions**:

- Select **Read and write permissions**.
- Tick **Allow GitHub Actions to create and approve pull requests** (needed for the fallback pull request).

**If `master` is protected** (a branch protection rule or ruleset that requires pull requests or status checks), the workflow cannot push to it. The sync will still run and check everything, but it will always open a pull request that someone must merge. To publish automatically, allow GitHub Actions to bypass that rule (rulesets: add it to the bypass list, where your plan allows it) or remove the requirement for `master`.

In Cloudflare Pages (**Workers & Pages > selene-web > Settings > Builds**), check that the production branch is `master` and automatic deployments are enabled.

#### 4. Create a GitHub token for the "Sync now" button

The `/admin` button asks GitHub to start the workflow. It needs a fine-grained personal access token:

1. GitHub, top-right avatar, **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. Name: `selene-web sync`. Resource owner: the owner of this repository (`chrisvdweth`). Expiration: up to one year; put a reminder in your calendar to replace it.
3. Repository access: **Only select repositories**, then pick `selene-web`.
4. Permissions > Repository permissions: **Actions: Read and write**. (GitHub adds **Metadata: Read-only** automatically.) Nothing else is needed.
5. Generate it and copy the token (it starts with `github_pat_`). You will not see it again.

If the repository belongs to an organisation, an organisation owner may have to approve the token before it works.

#### 5. Add the Cloudflare settings

Cloudflare dashboard, **Workers & Pages > selene-web > Settings > Variables and Secrets**, environment **Production**:

| Name | Type | Value |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Secret | The password for `/admin` (any user name works). |
| `GITHUB_SYNC_TOKEN` | Secret | The token from step 4. |
| `GITHUB_REPOSITORY` | Text | `chrisvdweth/selene-web` (owner/name of this repository). If omitted, the value in `src/data/content-sync.json` is used. |

Cloudflare applies new or changed variables only to new deployments. After saving, open **Deployments**, find the latest production deployment, and choose **Retry deployment** (or push any commit).

### Running a sync

Use whichever is convenient. All of them run the same workflow, and only one runs at a time (a second request waits for the first to finish).

- **From the site:** open `https://<your site>/admin`, sign in, and click **Sync now** in "Content sync". The page confirms the start and shows the result of the latest sync. "Sync history on GitHub" opens the list of runs.
- **From GitHub:** repository **Actions** tab > **Sync content** (left column) > **Run workflow** > branch `master` > **Run workflow**.
- **Automatically:** every Monday at 03:17 UTC. To change this, edit the `cron` line in `.github/workflows/sync-content.yml` (for example `"17 3 * * *"` for every day). An unchanged sheet and notebook repository produce no commit and no deployment, so a more frequent schedule is safe.
- **On your own computer** (developers): `npm ci`, then `npm run content:sync`, then the checks in [Checks](#checks), then commit and push the changed files under `public/notebooks/` and `src/data/`. To validate the sheet without changing files: `npm run sheet:fetch -- --check`.

### How long until it is live

The workflow usually takes 5 to 10 minutes. Cloudflare Pages then builds and deploys, which usually takes another few minutes. Expect the update on the live site about 10 to 15 minutes after starting. Reload `/admin` with a hard refresh to see the new figures.

### Checking that it worked

1. On GitHub, **Actions > Sync content**: the newest run has a green tick. Open it; the "Fetch notebooks and sheet" step lists any sheet warnings, and "Detect changes" says either "No content changes." or lists the changed files.
2. If something changed, the repository's commit list on `master` shows `chore(content): sync notebooks and sheet` by `github-actions[bot]`. Its description names the notebook commit and the sheet content hash.
3. In Cloudflare Pages, **Deployments** shows a new production deployment for that commit with status "Success".
4. On `/admin`, "Content sync" shows the new notebook commit, when this version of the sheet was first fetched, its content hash, and the warning count.

A green run with "No content changes." means the site was already up to date; nothing is committed or deployed and `/admin` keeps the earlier time.

### Rolling back

- **Fastest (seconds):** Cloudflare dashboard, **Workers & Pages > selene-web > Deployments**, find the last good production deployment, open its menu, and choose **Rollback to this deployment**.
- **Permanent:** on GitHub, revert the `chore(content): sync notebooks and sheet` commit (open the commit, or use `git revert <commit>` and push). Cloudflare deploys the reverted state.
- **Then fix the source.** The next sync downloads the newest sheet and notebooks again, so correct the Google Sheet (or ask the notebook author to fix the upstream repository) before running another sync. Until then, avoid pressing Sync now; to stop the weekly run temporarily, **Actions > Sync content > ... > Disable workflow**.

### Troubleshooting

| What you see | Cause | What to do |
| --- | --- | --- |
| Run fails at "Fetch notebooks and sheet" with `Sheet sync FAILED: N problems in the sheet` | The sheet breaks a rule in [Sheet checks](#sheet-checks). The log lists each problem with its tab and row. | Fix those rows in Google Sheets and run the sync again. Nothing was changed. |
| `the sheet URL did not return JSON` / `returned a web page instead` | The URL is an expired `script.googleusercontent.com` link, or the web app is not shared with **Anyone**, or Google showed a sign-in page. | Redo [step 1](#1-publish-the-apps-script-and-copy-its-exec-url) and update the URL ([step 2](#2-tell-the-site-which-url-to-use)). |
| `answered HTTP 404` (or another HTTP code) from the sheet host | The deployment was deleted or the URL is mistyped. | Copy the URL again from **Deploy > Manage deployments**. |
| Run fails at the notebooks fetch (for example `api.github.com ... returned 403`) | GitHub was briefly unavailable or rate-limited. | Run the sync again later. |
| Run fails with "Content was NOT published ... A pull request was opened instead" | A site check failed, or GitHub refused the push to `master` (branch protection, or `master` changed in a conflicting way). | Open the run, find the red step, and open the pull request. A developer fixes the problem and merges, or you fix the sheet and run the sync again. The live site is unchanged. |
| Run fails creating the pull request | "Allow GitHub Actions to create and approve pull requests" is off. | See [step 3](#3-allow-the-workflow-to-publish). |
| `/admin` says `Sync is not configured: add the GITHUB_SYNC_TOKEN secret` | The Cloudflare secret is missing, or was added without redeploying. | [Step 5](#5-add-the-cloudflare-settings), then redeploy. Meanwhile, start the sync from the GitHub Actions tab. |
| `/admin` says `GitHub rejected GITHUB_SYNC_TOKEN (HTTP 401)` | The token is wrong or expired. | Create a new token ([step 4](#4-create-a-github-token-for-the-sync-now-button)), replace the secret, redeploy. |
| `/admin` says `HTTP 403` | The token lacks **Actions: Read and write**, or an organisation has not approved it. | Edit the token's permissions or ask an organisation owner to approve it. |
| `/admin` says `HTTP 404` | `GITHUB_REPOSITORY` is wrong, or the token was not given access to this repository. | Check the variable and the token's repository access. |
| `/admin` says `HTTP 422` | The workflow file is missing on `master` or lost its `workflow_dispatch` trigger. | Restore `.github/workflows/sync-content.yml`. |
| `Cross-site request refused` | The request did not come from the `/admin` page itself. | Use the button on `/admin`. |
| `Sync status is unavailable here` | You are on `npm run dev`, which does not run Pages Functions. | Use the deployed site, or `npx wrangler pages dev dist` after `npm run build`. |
| Run is green but the map links did not change after editing `TopicDependencies` | Expected for now; see "Current limitation" above. Names should update. | Check `/admin` to confirm the sheet snapshot updated. |

### Alternative: Cloudflare deploy hook

Cloudflare Pages can also create a **deploy hook** (**Settings > Builds > Deploy hooks**): a secret URL that starts a new build when it receives a POST request. This project does not use one, because a deploy hook only rebuilds what is already committed. It does not fetch new notebooks or a new sheet, so on its own it would publish nothing new. Making it fetch would mean changing the Pages build command to `npm run content:sync && npm run build`, which publishes without running the tests first and keeps no history of content changes in Git (so `git revert` cannot undo a bad sheet edit). The GitHub workflow above is the supported path.

## Operations and attribution

Deploy only after provenance, content, link, and generated-output checks pass. Roll back bad material as described in [Rolling back](#rolling-back). The app is Apache-2.0; upstream notebook code is MIT and text/figures are CC BY 4.0.
