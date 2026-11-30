# Onboarder 2.0.0

Onboarder 2.0 expands the ways you can open a repository and inspect it from the web workspace, macOS source build, terminal, and Telegram.

- **GitHub repositories.** Open the account picker for a searchable list with descriptions and visibility. Sign in through GitHub CLI if the machine needs a GitHub connection. Use `onboarder github browse` in a terminal.
- **Telegram.** Open **System → Telegram**, enter a BotFather token, and pair one private chat. Buttons provide repository overviews, explanations, docs, dependency graph images, and read-only review. Access to the connected GitHub account is opt-in.
- **AI Connection.** Continue with an existing Hermes login or enter an API key for a preset. Fetch models and select one. For an OpenAI-compatible custom provider, give Onboarder the endpoint first. Use manual entry where a model list is unavailable.
- **Repository handoffs.** Generate a build brief scoped to one file or declaration and export a review handoff tied to the comparison with Change Stack context.

Read the [companion guide](PROJECT_COMPANION.md) for setup. Node.js 20 or later is required. The macOS source lives in [integrations/macos](../integrations/macos/README.md). The separately distributed 0.1.7 development download bundles Onboarder core 1.5.0.

## Run the tagged source

```sh
git clone --branch v2.0.0 https://github.com/Amitpandey88/onboarder.git
cd onboarder
npm ci --ignore-scripts
npm run build
node bin/onboarder.js --version
node bin/onboarder.js start
```
