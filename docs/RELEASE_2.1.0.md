# Onboarder 2.1.0

- Choose **Settings → Sidebar layout** for a vertical sidebar or a horizontal navigation row. On a narrow window, use the row’s arrows or scroll over it to reach the remaining tabs.
- Click the house icon beside the wordmark to return to **Project Home**. The toolbar information icon opens **About Onboarder** and shows the installed version.
- **Settings → Updates** holds release notes and update controls. When a release is available, a prompt opens. Choose **Later** or press Escape to leave a dot on Settings, then open the update details to clear it.
- **Settings → Web server settings** manages network binding, HTTPS, and tunnels in the browser workspace.

[Watch the workspace walkthrough](https://onboarder.amit.codes/#film) · [Website changelog](https://onboarder.amit.codes/docs/changelog/)

## Run the tagged source

```sh
git clone --branch v2.1.0 https://github.com/Amitpandey88/onboarder.git
cd onboarder
npm ci --ignore-scripts
npm run build
node bin/onboarder.js --version
node bin/onboarder.js start
```

The core requires Node.js 20 or later. The [Mac source build](../integrations/macos/README.md) uses the shared workspace. The separately distributed 0.1.7 Mac preview bundles core 1.5.0.
