# CLAUDE.md

Guidance for Claude (and humans) working on agent44 for React Native. Keep it current: when a convention changes, update this file in the same change.

## What this is

`@agent44/react-native`, the React Native SDK for [agent44](https://agent44.ai): support chat, help center with Ask AI, in-app messages (force updates, What's New…), push. It's a port of **agent44-flutter** (`agent44-ai/agent44-flutter`) and talks to the same API (`api.agent44.ai/v1`, server in `harithwick/agent44-nextjs`).

**Keep it in step with agent44-flutter and the server contracts.** Wire behaviour (endpoints, headers, query parameters, body fields, retry and polling rules, what's stored on the device) must match the Flutter SDK exactly. Where Flutter and the server disagree, the server wins: `app/api/v1/**` in agent44-nextjs, and its contracts in `docs/sdk/*.md` and `docs/developers/api-*.md`. When you port a change from Flutter, port its tests too.

## Rules

- Pure TypeScript, no native module of its own, so it works in Expo Go. Anything a native module would give (app version, bundle id, device model, pickers, secure storage) comes in through `configure` options (`appInfo`, `pickAttachment`, `storage`) with adapters documented in the README for Expo and bare RN.
- Peer dependencies stay these four: `@react-native-async-storage/async-storage`, `react-native-webview`, `react-native-safe-area-context`, plus `react` / `react-native`. Don't add a navigation, icon, SVG or gradient library: `<Agent44Provider>` has its own stack, and glyphs are drawn with views (`src/ui/glyph.tsx`).
- Every request goes through `Agent44Http` (`src/core/http.ts`): `Authorization: Bearer <key>`, `X-A44-Anonymous-Id`, `X-A44-User-Id`, `X-A44-User-Hash`, `User-Agent: agent44-react-native/<version>`, `X-A44-SDK: react-native`, `X-A44-SDK-Version: <sdkVersion>` and `X-A44-Platform: ios|android` (the device's OS; every agent44 SDK sends these three the same way). GETs keep ETags and retry network errors, 429 and 5xx; writes never retry. Ids and tokens never go in URLs.
- The Ask AI stream is NDJSON read with XMLHttpRequest's growing `responseText` (`postNdjson`), since RN's `fetch` has no streaming body. Unknown lines (the `{"status":"thinking"}` heartbeat) are skipped; 30 s without data fails it.
- Messages go through `MessageOutbox` (`src/messenger/outbox.ts`) with a client id; it only retries unasked once `/v1/messenger` says `idempotent_sends`.
- `identify` sends as the new user and keeps the identity only after success; a `logout` during it wins.
- The device attributes keys (`deviceAttributes()` in `src/core/device.ts`) are the dashboard's: `platform`, `app_version`, `build`, `os_version`, `device_model`, `locale`, `sdk` (`react-native`), `sdk_version`.
- Parsing is forgiving (`src/core/json.ts`): a missing or wrong field becomes undefined; an unknown content type, in-app message kind or doc node is skipped, never a crash.
- Links: `isAllowedContentLink`, `isAllowedCampaignLink`, `isAllowedStoreLink` (`src/core/links.ts`) decide what opens. Never open a link without them.
- Errors: `Agent44Error` (network / HTTP), `Agent44ArgumentError` (bad call, nothing sent), `Agent44NotConfiguredError` (dev builds only). Best-effort calls never reject; they go through `sdkError()` (logs in dev builds, calls `onError` in every build). Never log tokens, signatures or message contents.
- UI: colours from the palette (`src/theme/theme.ts`, same values as Flutter's `MessengerPalette`), text through `Txt`, strings from `Agent44Strings` (`src/ui/strings.ts`, generated from Flutter's `strings.dart`; keep the keys the same). Light and dark, font scaling, accessibility roles and labels, `start`/`end` instead of left/right for RTL.
- `sdkVersion` (`src/version.ts`) matches `package.json`.
- Known gaps against Flutter are listed in the README's "Not yet in this version" and in `CHANGELOG.md`: when you close one, take it out of both.

## Layout

- `src/core/`: http, NDJSON, identity, storage, device, links, log, observables.
- `src/models/`: API shapes and their parsers.
- `src/api/`: one class per API area (conversations, help, engagement, users, devices).
- `src/messenger/`: the outbox and `ChatController` (the chat's logic, no drawing).
- `src/engagement/`: the in-app message coordinator and store links.
- `src/client.ts`: `Agent44Client`, the headless client. `src/agent44.ts`: the `Agent44` facade.
- `src/ui/`: `Provider.tsx` (host, stack, overlays), `Router.tsx`, `context.tsx`, common pieces, and the screens under `messenger/`, `help/`, `engagement/`.
- `__tests__/`: Jest; `support/fakeFetch.ts` fakes the API.
- `example/`: an Expo app using the package from `file:..`.

## Commands

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # jest
npm run build       # react-native-builder-bob → lib/
```

CI (`.github/workflows/ci.yml`) runs all three on every push and pull request.

## Releasing

Trunk-based: `main` only, squash-merged PRs with Conventional Commit titles, and a `vX.Y.Z` tag runs `.github/workflows/release.yml`. The steps are in `RELEASING.md`; contributor rules in `CONTRIBUTING.md`.
