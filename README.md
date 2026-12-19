# Forge

Log your workouts like Strong: start one (or repeat your last), check off sets with a rest timer between them, and see
your history and personal records. Habits and nutrition (with nutrition-label and meal scanning) sit alongside.

A React + TypeScript + Tailwind web app, wrapped for iPhone with Capacitor. It follows NextTrain's setup
(`../NextTrain`), minus the server: Forge has none.

## How it works

- **Your data stays on your phone.** Everything you log is saved as JSON files in the app's own folder
  (`src/store.ts`), which iOS includes in the iPhone's iCloud backup. No account, no sign-in, nothing waits on the
  internet. In a browser (development) it lives in `localStorage` instead.
- **Lookups go straight from the phone** to the service that answers them: food search to USDA FoodData Central and
  Open Food Facts, AI scans to Anthropic with your own Claude key (Settings; kept in the iPhone's Keychain).
- **A workout in progress** is saved as you go, so a reload or a closed app loses nothing.
- **PRs**: a set is a PR when its estimated one-rep max (Epley) beats every earlier workout's for that exercise (reps,
  for bodyweight exercises).
- **Moving from the old server.** Until December 2026 data lived on a Forge server on Azure. The first launch of the
  on-device version copies it onto the phone, once (`src/moveToPhone.ts`); the TestFlight build passes that server's
  address as `VITE_API_URL`.

## Run locally

Requires Node 24.

```
cd Forge.Web && npm install && npm run dev        # http://localhost:5174
```

The port differs from NextTrain's, so both can run at once.

## Tests

```
cd Forge.Web && npm run lint && npm test && npm run build
```

Vitest covers PRs, estimated 1RM, "Previous" values, the workout in progress, and the rest of the app's logic. CI
runs it on every pull request, and builds the iPhone app (unsigned) to catch native breakage.

## Project layout

- `Forge.Web/src`: the app. `store.ts` is your data on the phone, `api.ts` reads and writes it (and makes the
  lookups), `draft.ts` is the workout in progress, `workouts.ts` the PR and formatting logic, `pages/` the screens
- `Forge.Web/plugins`: Forge's own native plugins (barcode scanner, Apple Health, Keychain, Screen Time)
- `Forge.Web/ios`: the iPhone project Capacitor builds into

## iPhone app (TestFlight)

No Mac needed: `.github/workflows/testflight.yml` builds the app on a GitHub Mac, uploads it to TestFlight, and sends
it to the testers. Run it from Actions, or `gh workflow run testflight.yml -f notes="What's new"`; the top of that file
lists its options and the App Store Connect key secrets it needs.

## Website (GitHub Pages)

The same web app is also a website, on GitHub Pages (free for a public repo) at https://longle7.github.io/Forge/: App
Store Connect links to its [privacy](https://longle7.github.io/Forge/privacy),
[terms](https://longle7.github.io/Forge/terms) and [support](https://longle7.github.io/Forge/support) pages. Merging
to `main` deploys it once CI passes (`.github/workflows/deploy.yml`). Its Content Security Policy is a meta tag that
workflow adds: **a new service the app calls must be added to `connect-src` there**, or the website can't reach it.
