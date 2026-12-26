## Unreleased

### Added

- **Get the reply by email.** When a conversation waits on your team and agent44 has no email address for the user, the chat shows a card asking for one, so the team's reply reaches them after they've left (`Conversation.askEmail`, set by agent44; turned off in Settings › Inbox › Email for chat visitors). The address is saved with the new `conversations.saveEmail`, and agent44 emails it a link to confirm it. "No thanks" hides the card in that conversation until the app restarts. New strings: `emailCaptureTitle`, `emailCaptureBody`, `emailCaptureLabel`, `emailCaptureHint`, `emailCaptureSave`, `emailCaptureDismiss`, `emailCaptureInvalid`, `emailCaptureSaved`, `emailCaptureSavedConfirmed`.
- **Workflow Email questions.** A field with `format: 'email'` opens the email keyboard with autofill, checks the address before sending it, and shows `emailCaptureHint` when it has no placeholder of its own.

## 1.0.2

### Fixed

- After a signed-in user's sign-in token expired, the launch ping (`/v1/identify`) failed even when `onTokenExpired` returned a fresh token: the retry sent the old token in the request body, which agent44 reads before the `X-A44-User-Token` header, so it was refused again with a 401 "This user couldn't be verified". The stored token now travels only in the header, which the retry rebuilds.

## 1.0.1

### Maintenance

- No changes to the SDK's code. A development dependency was updated, and from this release the React Native SDK's version number no longer has to match the Flutter, Android and iOS SDKs'.

## 1.0.0

### Release

- The first stable release, together with the Flutter, React Native, Android and iOS SDKs at the same version. From 1.0 the public API follows semantic versioning: minor and patch releases never break your code.

### Fixed

- The keyboard on Android: the chat's and Ask AI's message box, with Send and the attach buttons, sits on the keyboard instead of under it, in portrait and sideways. On a phone held sideways the top bar steps aside while the keyboard is up, so the message box and Send fit. The keyboard closes when another SDK screen opens, help search results scroll clear of it, and a long message leaves Send in view in landscape on iPhone.
- "Try again" after a failed help search searches again.
- In a short chat the team card stays at the top.
- Your own messages are in the normal text colour (they were in the brand colour, unreadable on the dark bubble in dark mode).
- The phone home shows the workspace's name beside its logo, as Flutter and the web do.
- Tablets: the navigation rail reaches the screen's edges, and every messenger tab has the home's column, so the close button stays in one place.
- The launcher sits above the navigation bar or taskbar when the app draws edge to edge (Android 15, tablets).

### Docs

- The README lists the Expo and React Native versions each release is tested on, and that a new Expo 58 app doesn't build for iOS with Xcode 26.3 (an `expo-modules-jsi` error, before the SDK is compiled).

## 0.8.0

### Added

- Motion, on the same timings as every agent44 messenger (agent44's `docs/sdk/motion.md`), all on the native driver: new messages rise in (yours from below, the team's and Ana's with a slight fade and scale, a burst 40 ms apart), the typing dots now pulse and lift in turn (they were still), Ana's eyes scan on a smoother curve, quick replies rise in one after another, the Send button and launcher press and spring back, the launcher's eyes blink three times after it appears and its badge pops in, screens pushed inside the SDK now come in from the end edge instead of sliding up, each tab's page rises in, and first loads show placeholder rows after 300 ms instead of a spinner. With Reduce Motion nothing moves or scales. `agent44Motion.animate = false` stills it all for tests.

### Fixed

- A quick-reply question shown with `Agent44.showMessage` lost its text in the chat: only its chips showed.
- Tapping a quick reply greyed out every chip; now the tapped one stays and the others fade out.
- The workspace logo showed a solid square of the brand colour while it loaded; it's now a placeholder that fades into the logo.

# Changelog

## 0.7.1

### Release

- The repository, docs and release workflow moved to github.com/agent44-ai.

### Added

- Every request names the SDK, its version and the device's OS in `X-A44-SDK` (`react-native`), `X-A44-SDK-Version` and `X-A44-Platform` (`ios` or `android`), the same three headers every agent44 SDK sends. agent44 shows them as the app's "SDK versions in use" and stores them on the contact (`sdk`, `sdk_version`, `platform`).
- Sign-in tokens: `Agent44User.token` proves the user with the workspace's sign-in provider (Firebase Auth, Supabase Auth, OpenID Connect), sent as `X-A44-User-Token` and `user_token` in `/v1/identify`; either it or `signature` is enough. `Agent44.updateUserToken` replaces it when the provider refreshes it, and `configure`'s `onTokenExpired` is asked for a fresh one when agent44 answers 401 `identity_token_expired`: requests refused at the same time share one call, and each is sent again once (a message keeps its `client_id`). `SecureIdentityStorage` keeps it in the secure store.
- Confirm cards: the AI agent can ask the user to confirm an action it would take for them. `ConfirmContent` draws as a card with Confirm and Cancel, then how it went; nothing happens until the user taps. `ConversationsApi.confirm` answers one (`confirmRefusal` reads the card back from a 409), and `ConversationsApi.capabilities` declares `confirm_card`, which `Agent44.configure` sets for the SDK's own chat.
- `Agent44Error.code`, `.body` and `.isTokenExpired`; the `user_token` error context.
- `<Agent44Embed route={…}>`: an SDK screen (help center, updates, conversations, the messenger…) inside the app's own layout, like Flutter's `Agent44.embed`, with no close button.
- Tablets: from 600pt wide the messenger has a navigation rail at the side, and its home two columns (conversations and news beside help and the newest update), as in Flutter.
- Plural forms in strings, ICU style: `'{n, plural, one {# minute ago} other {# minutes ago}}'`, chosen by the device's language. The README says how to supply translations (the SDK ships English only).
- Strings: `back`, `audio`, `supportUnavailable`, `keySetupTitle`, `keySetupHowTo`, `keySetupSteps`, `keySetupDebugOnly`, and the error sentences `errorRateLimited`, `errorServer`, `errorNotFound`, `errorUnauthorized`, `errorRejected`.

### Changed

- The chat matches Flutter's: the time next to the team's name and under the user's last message in a group ("Sent · 14:05" under the newest), "Today" / "Yesterday" / the date over each day, a Send button with its paper plane (44pt high, greyed until there's something to send), and a paperclip and a photo button side by side instead of one button and a menu.
- Icons are Flutter's line icons, drawn with views (no font characters, which changed with the device's font); updates have a megaphone, and the send plane mirrors in right-to-left layouts.
- Errors on screen are worded by what went wrong (offline, too many tries, agent44's side, gone, not allowed, refused) instead of the server's own message.
- The keyboard: the chat's and Ask AI's message box sits on the keyboard on every device (the offset is measured, not a fixed 60pt).
- The status bar's text is light over the SDK's dark screens and dark over light ones while they're up.
- An article's title is the API's (not the web page's "… - agent44"), and "Talk to the team" sits under every article.
- The home's newest update is a card with its image; an image that fails to load takes no room (no empty 16:9 box).
- Banners close with a swipe up when they're dismissible.
- Accessibility: the back button reads "Back" (it read "Close"), the confirm card announces how it went when its status changes, the unread badge keeps its size with large text instead of clipping, and the Send button, rating stars, attach buttons and text buttons are 44pt touch targets.
- The key setup screen and "Support isn't available right now." are in `Agent44Strings`, so apps can translate them.

## 0.7.0

Workflows replaced bot scenarios in agent44 (AI agent › Workflows). This release needs an agent44 server with workflows (`POST /v1/workflows/<slug>/run`, `starter` on `/v1/messenger`, `sender_kind` on messages); bot scenarios' route is gone, so 0.6.0's `runBotScenario` fails with a 404 against it.

### Breaking

- `Agent44.runBotScenario` and `Agent44Client.runBotScenario` are now `runWorkflow(slug)`, which calls `POST /v1/workflows/<slug>/run` for a workflow whose trigger is "started by your app". 404 for an unknown or turned-off workflow, or one the workspace's plan doesn't run; 409 when the conversation is already in a workflow.

### Added

- The messenger's starter (`MessengerSettings.starter`, `WorkflowStarter`): a new chat shows the workflow's greeting and question before anything is stored, with the question's choices as quick replies. The chat's first message, tapped or typed, carries it back (`ConversationsApi.create`'s `starter`, `StarterAnswer`, kept with the message in the outbox), and the conversation opens with the workflow's messages.
- Quick replies: a picker with `style: 'quick_replies'` draws its choices as chips over the message box (`<QuickReplies>`, `ChatController.quickReplies`), for the newest message only, until it's answered. The bubble shows the question alone.
- `Message.senderKind` (`'ai_agent'` or `'workflow'`) and `isFromAiAgent()`: a workflow speaking under the workspace's name gets an initials tile, never the AI agent's face or the AI label.

## 0.6.0

### Added

- In-app messages whose button starts a chat (`open_chat`, action `openChat`): the button opens a new conversation, where the workspace's AI agent answers first when it's on. The SDK declares the `open_chat` capability, so released SDKs never get these messages.
- `MessengerSettings.showUpdates`: the messenger leaves out its Updates tab (and Home's See all link to it) when the workspace switches it off in Design studio › Messenger (`show_updates` in `/v1/messenger`). The newest update still shows on Home.

### Changed

- The AI agent has a face, the same as on the web and the other SDKs (agent44's Horizon character): a dark planet tinted from the brand colour with two white eyes. It shows beside the AI agent's messages, its typing indicator is the eyes sliding side to side instead of three dots (still with Reduce Motion), and `Agent44Launcher` shows the eyes instead of a chat bubble. Teammates keep their photo or initial.
- "Powered by agent44" opens `https://agent44.ai/?utm_source=react_native_sdk&utm_medium=referral&utm_campaign=powered_by` in the browser (`POWERED_BY_URL`), and shows at the bottom of the help center and the Updates tab too, as in the Flutter SDK; the same link (with each SDK's own `utm_source`) as the web messenger and the other SDKs.
- The messenger's Updates tab leads with the newest update, large (its main image, labels and date, title and a two-line summary, with no card around it), then lists the earlier ones under "Earlier" as a title and date on one line.
- The help center's home is laid out like the web messenger's Help tab: a pill-shaped search field, the help center's tabs as pills (near-black when selected), then the tab's collections (name, description, article count) and loose articles as rows on the page instead of inside cards. A collection's screen lists its sub-collections and articles the same way.
- Changelog labels: "New" is in the brand colour and the others are grey on every SDK.
- The Updates list has no "Load more" button: the next page loads by itself as you scroll near the end, with a small spinner until it arrives.
- Screens that are still loading their first content (Updates, Help, Messages) show only a spinner, without the title bar.
- The help center's tab pills are smaller (36 points high, still a 44-point tap area).

### Fixed

- Screen readers read out a reply that arrives while the chat is open (who wrote it, then its text), and conversations' unread dots say "Unread reply". New strings: `unreadReply`, `incomingMessage`, `sentAFile`.
- An in-app chat message moves up with the keyboard, and its text scrolls when there isn't room for it and the reply box.
- A banner's close button can be reached with a screen reader (it was inside the banner's own button).
- A message waiting for an event (`trigger`) is no longer lost when the app tracks the event before the launch check has its messages, or while another message is on screen: the event waits (up to a minute, the last 10 events) and its message shows once the check lands or the message on screen closes.

## 0.5.0

### Added

- Surveys: an in-app message can ask a 0 to 10 score, a star rating, a choice or a written answer (kind `survey`, `InAppMessage.survey`, `client.engagement.respondToSurvey`). A star rating at or above the survey's threshold offers the store's review page afterwards.
- Event triggers: a message with `triggerEvent` waits for `Agent44.trackEvent` with that name instead of showing at launch.
- Two button actions: `deepLink` (the app's own scheme, opened only when it's in `deepLinkSchemes`) and `requestPush`, which calls the new `configure({ requestPushPermission })` callback.
- `/v1/prompts` is sent `caps` (`client.engagement.capabilities`) so agent44 only returns messages this app can show, and `push=granted` once notifications are allowed.
- Push registration sends `timezone` and `utc_offset_minutes`, for campaigns sent at each user's local time.
- Changelog updates and posts show their main image (`ChangelogEntry.image`, `Post.image`, set in the dashboard's editor) above the title.
- `Agent44.pushImageUrl(data)` reads a campaign's image (`a44_image`): an `https://` address or undefined, for your own notifications or a notification service extension.
- The SDK reports changelog updates and posts as seen and opened (`client.engagement.trackChangelog`, `trackPost`; once each per session, best effort), so the dashboard's Engagement analytics count what happens inside the app.

### Changed

- On tablets and in landscape, a screen's content sits in a centred column up to 640 points wide, instead of the phone layout stretched edge to edge. The backdrop and the messenger's tab bar still span the screen.
- The help center's home no longer has an Ask AI button, as in Flutter. Ask AI still opens from a search and from `Agent44.showAskAi()`.
- "Sent" shows under your last message once it's delivered.
- The Updates tab is titled "Latest updates", the home's update row shows its date when it has no summary, and "Send us a message" has its icon at the end, as in the other SDKs.

### Fixed

- Text and icons on a brand-coloured button (Ask AI, the launcher) are now white whenever white reaches 3:1 on the brand colour, and black only on light colours such as yellow or orange. Before, white needed 4.5:1, so a saturated colour like pure red got black text that was hard to read.

## 0.2.0

### Added

- The home's greeting ends in "!" ("Hi there!") with a waving hand drawn by the SDK itself (wave.svg, bundled), instead of the 👋 emoji, which didn't draw on devices without an emoji font. The greeting, screen titles and the selected tab's label are a step lighter.
- The tab bar's colour runs on under the home indicator, instead of the page's grey.
- Every SDK screen (home, messages, chat, help center, collections, articles, search, Ask AI, the changelog and posts) now sits on the messenger home's backdrop: a soft wash of the brand colour from the top end corner with twinkling brand-coloured dots. It is one shared component, still under Reduce Motion. It's drawn from brand-tinted image masks, so no SVG or gradient library is needed.
- A missing, malformed or refused public SDK key no longer leaves the app stuck or the screens empty. The SDK's screens show "agent44 isn't set up", what's wrong with the key and, in debug builds, the steps to get one from Settings › Apps. Release builds say only that support isn't available.
- `configure` with a missing or malformed key no longer throws in dev builds.

### Fixed

- On Android, the chat and Ask AI composers now stay above the keyboard. The SDK's screens sit in a translucent modal, where `adjustResize` doesn't apply, so they now avoid the keyboard with padding on both platforms.
- Example: says on the home screen when agent44 isn't set up (no or bad key), uses react-native 0.81.5, and resolves the SDK through its `source` export, so Metro no longer warns about `lib/`.

## 0.1.0

The first release of agent44 for React Native, a port of agent44 for Flutter 0.3.0 against the same API.

- `Agent44.configure` with per-platform keys, `appInfo` for what React Native can't read without a native module, a theme, strings, welcome messages, deep link schemes, `onError` and an attachment picker. A bad key throws in development builds and turns the SDK off in release builds.
- `<Agent44Provider>`: the SDK's screens in a modal with their own stack (no navigation library needed), the launch's in-app message and banners. `<Agent44Launcher>`: the chat button with the unread count.
- Users: `identify` (kept only once agent44 has it; a logout during it wins), identity verification with `X-A44-User-Hash`, `SecureIdentityStorage` for the Keychain / Keystore, `logout`, `setAttributes`, `setSegments`, `trackEvent`.
- Chat: the latest open conversation or a new one, optimistic sends through a persisted outbox with client ids (retried by itself only once agent44 says it stores them), "Sending…" and "Not sent" with Try again and Delete, polling that follows `X-A44-Poll-After` and backs off offline, older pages, typing, the AI badge and cited sources, attachments, pickers, fields, carousels, CSAT, local and welcome messages, bot scenarios.
- Messenger with Home, Messages, Help and Updates tabs; help center with tabs, collections, search, articles in a web view (`?a44_embed=sdk`) and streamed Ask AI answers; changelog and posts.
- In-app messages: force and recommended updates (with the store page from the message, Google Play or Apple's lookup), What's New, modals, sheets, banners and chats, once per launch, with frequency and seen records.
- Push: `setPushToken` (APNs on iOS, FCM on Android), `handlePushTap` (replies open their conversation, even when tapped before the SDK is ready), `handleForegroundPush`, `isAgent44Push`.
- Light and dark mode, font scaling, screen reader labels and right-to-left layouts.

Not yet in this version (see the README): the tablet layout with a navigation rail, `embed()` for putting a screen inside your own, and Flutter's vector glyphs, gradient and brand dots.
