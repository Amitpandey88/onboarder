# Use the repository prompts, GitHub picker and Telegram bot

These commands are available from this development checkout. From its root run `npm ci --ignore-scripts` and `npm run build` once. The examples use the checkout’s CLI so an older global installation cannot shadow the new features.

## Build a similar project

Open **About project → Create a project build prompt**. Describe the project you want, select **Generate prompt**, then **Copy prompt**. It works with a browser-picked folder, local checkout or cloned repository. The same generator works from the terminal.

```sh
node bin/onboarder.js build-prompt . --goal "Build an offline explorer for Python teams" > build-brief.md
node bin/onboarder.js build-prompt https://github.com/Amitpandey88/onboarder
```

The brief includes declared purpose when available, entry points, sample imports and exports, shared modules, languages, libraries, services, scripts, docs and test paths. Scan limits are visible. Give the receiving model access to the reference or supply the missing behavior. The file contains repository metadata and paths. Generation runs locally and you choose where to share it.

### Build one feature

In **Explore**, select a file and choose **Details → Build brief**. Keep **Entire file** or choose a declaration by name and line. Edit the build goal, review the observed evidence, design decisions and unanswered questions, then choose **Copy brief** or **Download Markdown**.

```sh
node bin/onboarder.js build-prompt . --file src/cli/explorer/session.ts --symbol openRepoOrClone \
  --goal "Build a flow that opens a folder or clones and scans a repository"
node bin/onboarder.js build-prompt . --revision HEAD --file src/cli/explorer/session.ts --symbol openRepoOrClone
```

Use `--symbol name:line` to select between duplicate declarations. The default captures the working tree. `--revision` reads one committed snapshot from a local checkout. Browser-picked folders identify their scan without a Git revision.

The brief shows a bounded path of static imports from a detected entry point, direct imports and tests linked by imports when available. Verify behavior with the reference and run a focused success and failure case in the destination project. A partial scan identifies its scope. A listed file without a parsed outline still produces a file brief. If a file or declaration has moved or been renamed, rescan and select its updated location.

For a change already under review, use **Review → Run review → Export agent prompt**. You can also open Review from **Change Stack** and export the same captured range. The Markdown includes the comparison fingerprint, coverage, up to 20 changed files and up to 25 severity-ordered findings with locations and verification steps.

Committed ranges include Change Stack groups, files with missing patch coverage, and links by path to estimated callers and related tests when that context is available. Staged and working-tree reviews use their captured patch evidence. Model findings are labelled as inferences. For local comparisons, the export checks the selected refs, diff and review profile against the captured fingerprint. If they changed, run Review again. GitHub PR exports identify the retained capture and direct you to refresh the PR before acting.

```sh
node bin/onboarder.js review . --staged --prompt
node bin/onboarder.js review . --base HEAD~1 --head HEAD --prompt
```

## Browse the GitHub account on this machine

In the macOS app or local web UI, choose **Browse my GitHub repositories** on the project home screen. The picker loads all repositories your account can access, most recently pushed first. Filter by name or description, select a repository, then press **Clone & open**. On macOS you can choose a temporary or permanent checkout.

In a terminal, run `onboarder github browse` or choose **Browse my GitHub repositories** in `onboarder explore`. Enter a repository number to open it, or use `n` and `p` to change pages. Scripts can read names, visibility, descriptions and URLs with `onboarder github repos --page 1 --json`.

The picker reads your system’s github.com HTTPS Git credential. To connect an account, choose **Sign in to GitHub** (or type `login` in the terminal), open the GitHub device page, and enter the displayed code. Sign-in requires GitHub CLI on the machine running Onboarder. After approval, Onboarder configures GitHub CLI as Git’s github.com credential helper for private checkouts and loads your repositories. Account browsing is available to the local workspace owner. [GitHub CLI](https://cli.github.com/) · [GitHub sign-in](https://cli.github.com/manual/gh_auth_login)

## Connect your own Telegram bot

Open **Settings → Telegram → Set up bot** in the macOS app or the web UI on the machine running Onboarder. Create a bot with [@BotFather](https://t.me/BotFather), paste its token, and choose **Save and connect**. Add aliases for the local checkouts or public GitHub repositories you want to browse. To include the machine’s connected GitHub account and its private repositories, enable **Allow browsing repositories from this machine’s connected GitHub account**.

Choose **Get pairing code**, open the bot, and send the displayed `/pair` command in a private chat within five minutes. The paired owner can open **Saved projects** or **My GitHub repos**, then use buttons for repository overview, explanations, README and docs, file search, code excerpts, dependency graph images, health, tours, build prompts, recent commits, and working-tree review of saved local checkouts. Use `/docs path/to/file.md` to read a specific document and `/menu` to return to the repository chooser. Explanations use the static codebase analysis.

Keep the Mac app or web server running for the bot to respond. Only one polling service can use a bot at a time. **Disconnect** stops the gateway and removes its saved token and pairing. Saving a different token requires pairing again. [Telegram Bot API](https://core.telegram.org/bots/api)

## Run a private Telegram bot on a VPS

Use one dedicated bot per polling worker. Create it with `/newbot` in Telegram’s official **@BotFather**. Put its token on the host. Obtain the numeric ID of each person who should receive project information. For example, an operator can send a DM to a newly created bot and inspect the sender ID in a local Bot API client before starting polling. [Telegram bot setup](https://core.telegram.org/bots/tutorial) · [Telegram Bot API](https://core.telegram.org/bots/api#getupdates)

Create a private environment file. For the systemd user service below its path is `~/.config/onboarder/telegram.env`. Use mode `0600`, keep it outside your repository, and substitute your own values.

```ini
ONBOARDER_TELEGRAM_TOKEN=BOTFATHER_TOKEN
ONBOARDER_TELEGRAM_USERS=123456789
ONBOARDER_TELEGRAM_PROJECTS='{"app":"/srv/repos/my-project","team":"my-org/private-repo"}'
```

A one-user installation grants that user all aliases by default. When adding a second user, set a grant array for every allowed ID. An empty array grants only the direct public-lookup commands.

```ini
ONBOARDER_TELEGRAM_USERS=123456789,987654321
ONBOARDER_TELEGRAM_ACCESS='{"123456789":["app","team"],"987654321":["app"]}'
```

Restart the worker after changing grants. Removing a user ID revokes the bot entirely. Removing an alias revokes that alias for the recipient and removes its scheduled digest when the enabled scheduler next runs.

A local alias reads the checkout currently on disk. A GitHub alias reads the server’s view of the repository. For a private GitHub alias, optionally add `GH_TOKEN` to the service environment with read access to that repository’s metadata and contents. Direct owner/repo requests use public GitHub access. The bot contacts Telegram outbound over HTTPS and needs no inbound HTTP port. Telegram receives replies, including any private filenames or commit titles returned to an allowed user.

For a foreground check, load the file into the current shell and run the CLI from the built checkout.

```sh
set -a
. "$HOME/.config/onboarder/telegram.env"
set +a
node bin/onboarder.js telegram check
node bin/onboarder.js telegram run
```

`check` verifies the bot identity and checks for an existing webhook. In a private DM try the following commands.

| Message | Response |
| --- | --- |
| `/repos` | Configured aliases |
| `/summary app` | Local scan size, languages, entry points, health and heuristic finding count |
| `/ask app src/server/router.ts` | Static file explanation and direct dependencies |
| `/ask app where is login` | Ranked paths in the local search index |
| `/summary owner/repo` | GitHub description, primary language and default branch |
| `/summary https://github.com/owner/repo` | The same summary from a pasted GitHub link |
| `/ask owner/repo where are tests` | Matching GitHub tree paths and captured commit, with a root-listing fallback |
| `/ask owner/repo src/api.ts` | File symbols and imports from that revision for a supported source file up to 128 KiB |
| `/changes team` | Five recent default-branch commits for a GitHub alias |

Answers use repository facts. Group messages and unlisted senders are ignored. Keep frequently queried large projects in a local checkout. GitHub can rate-limit public requests. A blocked recipient or invalid reply is skipped. Transient API failures back off. A crash between sending and acknowledging an update can repeat a read-only reply.

### Source-grounded questions and daily digests

Send `/mobile` to see the commands. `/ai app How does src/server/router.ts match a route?` reads a small set of redacted excerpts from committed local `HEAD` or the GitHub default branch at an exact commit. It shows line ranges and marks coverage partial. `/follow app What happens for an unknown route?` uses your last question on that alias. Context expires after 30 minutes or when the worker restarts. `/forget app` clears it immediately.

By default, `/ai` returns factual excerpts. To opt the worker into model answers, set these values in the private service environment and restart.

```ini
ONBOARDER_TELEGRAM_AI_BASE_URL=http://127.0.0.1:11434/v1
ONBOARDER_TELEGRAM_AI_MODEL=YOUR_CONFIGURED_MODEL
# Optional for authenticated HTTPS providers:
# ONBOARDER_TELEGRAM_AI_API_KEY=YOUR_PROVIDER_KEY
```

The endpoint uses the OpenAI-compatible chat-completions format over HTTPS or loopback HTTP. Confirm that your provider is approved to receive the repository material. The bot previews the provider, model, question, previous question if applicable, and the exact evidence payload. Only `/ai-send CODE` in the same private chat within ten minutes forwards that payload. A changed commit, lost repository access or expired code invalidates the preview. The answer cites commit, file and line ranges. A provider outage or invalid citations falls back to the previewed factual excerpts. Keep the existing `/ask` and `/summary` commands for direct factual lookups.

To opt the worker into scheduling, set `ONBOARDER_TELEGRAM_DIGESTS=1` and restart. Each person must then preview and subscribe to each alias in their own DM.

| Message | Action |
| --- | --- |
| `/digest app 09:00 Asia/Kolkata` | Preview up to five recent commit titles and choose a daily time and IANA timezone |
| `/subscribe CODE` | Confirm the proposed delivery within ten minutes |
| `/digests` | List your active schedules |
| `/unsubscribe app` | Stop future digests for the alias |

Digests use Git data without a model provider. They send once per subscribed alias and local calendar date, at or shortly after the chosen time. A worker restarting later that day can catch up. Delivery claims are written before sending and retained for 35 days, so a lost Telegram send response or a crash at that point can skip that day’s digest. A restart will avoid a repeated send. The state directory contains recipient IDs, alias grants tied to repository targets, schedule settings and delivery claims. It contains no excerpts, chat text or API keys. It defaults to `~/.local/state/onboarder/telegram/<bot-id>`. Set `ONBOARDER_TELEGRAM_STATE_DIR` to an absolute base path to use a different persistent volume. Keep it private and use the same path across restarts. [Telegram send API](https://core.telegram.org/bots/api#sendmessage)

Remove the three model environment settings to roll back to factual answers. Set `ONBOARDER_TELEGRAM_DIGESTS=0` to pause delivery while retaining subscriptions. Restart the worker for either change.

### Keep the worker running

Place this unit at `~/.config/systemd/user/onboarder-telegram.service` under the VPS account that can read the configured repositories. Replace the Node and checkout paths with the absolute paths on that machine. The service runs independently of the web server.

```ini
[Unit]
Description=Onboarder Telegram repository assistant
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/onboarder
EnvironmentFile=%h/.config/onboarder/telegram.env
ExecStart=/usr/bin/node /opt/onboarder/bin/onboarder.js telegram run
Restart=on-failure
RestartSec=15
UMask=0077
NoNewPrivileges=yes

[Install]
WantedBy=default.target
```

```sh
systemctl --user daemon-reload
systemctl --user enable --now onboarder-telegram.service
systemctl --user status onboarder-telegram.service
journalctl --user -u onboarder-telegram.service -n 30
```

For a user service that must survive logout and start at boot, the VPS administrator can enable lingering with `loginctl enable-linger USERNAME`. Confirm delivery after restarting the service. To disconnect, run `systemctl --user disable --now onboarder-telegram.service`. Rotate a compromised token in BotFather. If polling reports a conflict, check for an existing webhook or another worker using the same bot before restarting.
