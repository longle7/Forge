# Family Controls (Distribution) request

Time Out blocks apps with Apple's Screen Time APIs (Family Controls, Managed Settings, Device Activity). Those build and
run in development, but a TestFlight or App Store build is signed with the Family Controls entitlement only after Apple
approves it for each bundle ID, and signing fails without it. So Time Out is off for now: its code and tests are all here,
but the app hides it (`TIME_OUT` in `Forge.Web/src/timeout.ts`) and the iPhone build leaves Screen Time out.

## Turning Time Out on

1. Once Apple has approved both bundle IDs below, tick **Family Controls (Distribution)** for each one: developer.apple.com →
   Certificates, Identifiers & Profiles → Identifiers → the ID → Additional Capabilities.
2. Revert the commit "Leave Screen Time out of the iPhone build" (`git log --grep="Leave Screen Time out"`). It brings back
   the plugin, the entitlement, and the TimeOutMonitor extension. Then run `npm install` in `Forge.Web`.
3. Set `TIME_OUT` to `true`, and update `EFFECTIVE_DATE` in `Forge.Web/src/legal.ts`: the Privacy Policy covers Screen
   Time again.
4. Merge, and run TestFlight.

## How to send it

1. Sign in as the Account Holder at https://developer.apple.com/contact/request/family-controls-distribution
2. Send one request for each bundle ID below (the form asks for one at a time), pasting the text under it.
3. Apple answers by email, usually in a few days to a few weeks. Once both are approved, turn Time Out on (above).

| Bundle ID | What it is |
|---|---|
| `com.longledev.forge` | Forge, the iPhone app |
| `com.longledev.forge.TimeOutMonitor` | its Device Activity Monitor extension |

Team ID: `3CXXU244US`. App Group used by both: `group.com.longledev.forge`.

## Text to paste

**App name:** Forge

**Bundle IDs:** com.longledev.forge (app) and com.longledev.forge.TimeOutMonitor (Device Activity Monitor extension)

**How the app uses Family Controls:**

> Forge is a fitness app: workouts, food logging, weigh-ins, and daily habits. Its Time Out feature lets a person
> limit their own distracting apps until they've done their healthy goals for the day, for example "keep Instagram and
> TikTok blocked until I've logged today's workout," or "block social media for the rest of the day after 30 minutes."
>
> The person makes one or more Time Out plans. For each, they choose the apps, categories, or websites with Apple's
> FamilyActivityPicker, and pick the goals that unlock them (finish today's workout, log a number of meals, weigh in,
> finish today's habits) and an optional daily time limit.
>
> Forge requests authorization with AuthorizationCenter.requestAuthorization(for: .individual): it is only ever used by
> a person on their own iPhone, to manage their own screen time. It does not manage a child's device and has no
> parent/child setup.
>
> - ManagedSettingsStore (one named store per plan) shields the chosen apps while the plan's goals aren't met, and
>   clears the shield as soon as the person logs what unlocks them.
> - DeviceActivityCenter monitors a daily schedule for each plan. The Device Activity Monitor extension
>   (com.longledev.forge.TimeOutMonitor) re-applies goal plans' shields at the start of each day, since goals reset
>   daily, and shields a plan's apps for the rest of the day when its daily time limit is reached.
>
> The selection from the picker is kept only on the device, in the app's App Group, as the opaque tokens Apple
> provides. Forge never sees which apps were chosen, never sends any Screen Time data off the device, has no ads or
> analytics, and does no tracking. The person can change or delete a plan at any time in the app, and can revoke
> Screen Time access in Settings.
>
> The extension needs the entitlement because it runs on its own (with Forge closed) to apply the shields at midnight
> and at the daily limit.
