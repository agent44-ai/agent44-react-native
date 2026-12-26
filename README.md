# agent44 for React Native

Add customer support to your React Native app in a few minutes: a chat with your team and AI agent, a help center, "update your app" screens and What's New. You manage all of it from your [agent44](https://agent44.ai) dashboard.

Works on **iOS and Android**, in **Expo** (including Expo Go) and **bare React Native**. The package is pure TypeScript: no native module of its own, so there's nothing to link and no `pod install` beyond what its peer dependencies need.

It's the React Native port of [agent44 for Flutter](https://github.com/agent44-ai/agent44-flutter): the same API calls, the same behaviour, the same screens.

The package is `@agent44/react-native` on npm. Also available for [Flutter](https://github.com/agent44-ai/agent44-flutter), [iOS](https://github.com/agent44-ai/agent44-ios) and [Android](https://github.com/agent44-ai/agent44-android).

**Guides:** [agent44 for React Native](https://agent44.ai/platforms/react-native) · [Add support chat to a React Native app](https://agent44.ai/blog/react-native-support-chat) · [Force an app update in React Native](https://agent44.ai/blog/force-update-ios-android-react-native) · [Show a What's New screen](https://agent44.ai/blog/whats-new-screen) · [developer docs](https://agent44.ai/help-center/developers)

---

## Quick start

### 1. Get your SDK key

In agent44, open **Settings › Apps**, pick your app (or **Add app**) and click **Create SDK key**. Copy it: it starts with `a44_pub_` and is shown only once.

> Your app is on both stores? Add it once for iOS and once for Android. You'll get one key for each.

### 2. Install the package

With Expo:

```sh
npx expo install @agent44/react-native @react-native-async-storage/async-storage react-native-webview react-native-safe-area-context expo-application
```

With bare React Native:

```sh
npm install @agent44/react-native @react-native-async-storage/async-storage react-native-webview react-native-safe-area-context react-native-device-info
cd ios && pod install
```

`expo-application` (Expo) or `react-native-device-info` (bare) isn't needed by the SDK itself: step 3 uses it to pass your app's version.

If `pod install` (or `expo run:ios`) fails with `Unicode Normalization not appropriate for ASCII-8BIT`, your shell isn't using UTF-8: run `export LANG=en_US.UTF-8` first. That's a CocoaPods requirement, not the SDK's.

The three peer dependencies are required:

| Package | What the SDK uses it for |
|---|---|
| `@react-native-async-storage/async-storage` (1.21 or 2.x) | The anonymous id, the signed-in user, seen in-app messages, unsent messages |
| `react-native-webview` (13 or later) | Help articles, which open as your help center's web page |
| `react-native-safe-area-context` (4 or later) | Keeping the SDK's screens clear of the notch and the home indicator |

It needs React Native 0.74 or newer (Hermes, the New Architecture or the old one). Each release is tested in fresh apps on Expo SDK 54 (React Native 0.81) on iOS and Android, and on Expo SDK 58 (React Native 0.88) on Android.

> **Expo SDK 58 on iOS:** a new Expo 58 app doesn't build with Xcode 26.3. The error is in Expo's own `expo-modules-jsi` ("sending 'slot' risks causing data races"), before the SDK is compiled, so it isn't something this package can fix. Until Expo ships a fix, use Expo SDK 54 (what the example app uses), or the Xcode version Expo 58 lists.

### 3. Start the SDK

Call `configure` once, as early as you can, and wrap your app in `<Agent44Provider>`:

```tsx
import { Agent44, Agent44Provider } from '@agent44/react-native';
import * as Application from 'expo-application'; // or react-native-device-info, below

Agent44.configure({
  publicKeyIos: 'a44_pub_YOUR_IOS_KEY',
  publicKeyAndroid: 'a44_pub_YOUR_ANDROID_KEY',
  appInfo: {
    appVersion: Application.nativeApplicationVersion,
    build: Application.nativeBuildVersion,
    bundleId: Application.applicationId,
  },
});

export default function App() {
  return (
    <Agent44Provider>
      <YourNavigation />
    </Agent44Provider>
  );
}
```

`<Agent44Provider>` shows the SDK's screens over your app (in a modal with its own small stack, so it works with React Navigation, Expo Router or no navigator at all), the launch's in-app message, and banners. Put it inside your own providers and outside your navigator.

Bare React Native without Expo modules: use react-native-device-info instead, as below.

**`appInfo` matters.** React Native can't read your app's version without a native module, and the SDK has none, so pass it. agent44 uses the version to pick help articles, What's New and update prompts, and the bundle id to find your store page for "Update now". With react-native-device-info:

```ts
import DeviceInfo from 'react-native-device-info';

Agent44.configure({
  publicKeyIos: '…',
  publicKeyAndroid: '…',
  appInfo: {
    appVersion: DeviceInfo.getVersion(),
    build: DeviceInfo.getBuildNumber(),
    bundleId: DeviceInfo.getBundleId(),
    deviceModel: DeviceInfo.getModel(),
  },
});
```

The platform, OS version, Android API level and Android device model are read from React Native itself. On iOS pass `deviceModel` (`Device.modelName` from expo-device, or `DeviceInfo.getModel()`) if you want your team to see it.

### 4. Add a chat button

Put the round chat button in the corner of any screen. It shows the unread count, and a tap opens the chat:

```tsx
import { Agent44Launcher } from '@agent44/react-native';

<View style={{ flex: 1 }}>
  {/* your screen */}
  <Agent44Launcher />
</View>
```

It sits on the side set in agent44 (**Design studio › Messenger**, Launcher position); pass `position="left"` or `bottom={96}` to move it. You can also open the chat from your own button:

```tsx
<Button title="Chat with us" onPress={() => Agent44.openChat()} />
```

**That's it.** Run your app, tap the button and send a message. It appears in your agent44 inbox, and the "Install the SDK" step in your dashboard's setup checklist ticks itself off.

**Check it worked.** Open the chat: you should see your workspace's name and greeting. If the key is wrong or missing, a setup screen says what's wrong with it instead, and the debug console logs `agent44: showing the key problem in place of a screen: …`.

Before you submit to the App Store or Google Play, see [Data the SDK collects](#data-the-sdk-collects).

---

## Tell agent44 who your users are

Call this after your user signs in, so your team knows who they're talking to and the user sees their conversations on every device:

```ts
await Agent44.identify({
  userId: user.id,       // your app's own user id
  email: user.email,     // everything else is optional
  name: user.name,
  phone: user.phone,
  avatarUrl: user.photoUrl,
  company: {
    name: 'Acme',
    url: 'https://acme.com',
    employment: { title: 'CTO' },
    geolocation: { city: 'London', country: 'GB' },
  },
  signature: user.agent44Hash, // see "Verify your users" below
});
```

And when they sign out:

```ts
await Agent44.logout();
```

`identify` rejects with an `Agent44Error` when agent44 can't be reached. Catch it and try again later: the previous identity stays in place until it works. `logout` never rejects for network errors, so it's safe to await in your sign-out flow.

People can chat before they sign in too. Their conversations move to their account when you call `identify`.

### Verify your users

Without verification, agent44 trusts the id you send. Anyone with your app's key and a user's id could then read that user's conversations. Identity verification stops that, and **new workspaces start with it enforced**: until your server signs user ids, `identify` is refused (401) and signed-in screens show their error state, while people who haven't signed in chat as usual.

1. In agent44, open **Settings › Identity verification** and click **Generate secret**. The secret starts with `a44_idv_` and is shown only once: copy it into your server's configuration. It belongs on your server only. One secret covers every app in the workspace (iOS, Android and web).
2. When your app signs in, have your server compute the HMAC-SHA256 of the user's id, keyed with the whole secret (the `a44_idv_` included). Return it as lowercase hex.
3. Pass it as `signature` to `Agent44.identify`. The SDK sends it with every request (`X-A44-User-Hash`).
4. If Enforce is off in your workspace, click **Turn on Enforce** once your app version with signatures is live.

```js
// Node, on your server
crypto.createHmac('sha256', process.env.AGENT44_IDENTITY_SECRET).update(user.id).digest('hex');
```

While Enforce is off, nothing is refused: a missing or wrong signature is ignored and the id is trusted as sent. While it's on, a user id with a missing or wrong signature gets a 401: `identify` rejects with an `Agent44Error` with `statusCode` 401 (and nothing is saved), and the screens show their error state. Use ids that can't be guessed either way: your database id or a UUID, not an email address or a number like `42`.

### Verify with your sign-in provider instead

If your app signs people in with Firebase Auth, Supabase Auth or an OpenID Connect provider (Auth0, Clerk, Cognito…), connect it in **Settings › Identity verification** and pass the user's sign-in token instead of a signature: no server code needed. The token's `sub` must be the `userId` you pass. Either proves the user; sending both is fine.

```ts
const user = auth().currentUser!;
await Agent44.identify({ userId: user.uid, token: await user.getIdToken() });

// Keep it fresh, so most requests never meet an expired token.
auth().onIdTokenChanged(async (u) => {
  if (u) await Agent44.updateUserToken(await u.getIdToken());
});
```

When agent44 answers that the token has expired, the SDK calls `configure`'s `onTokenExpired` once for every request refused at that moment, stores what it returns and sends each request again, once:

```ts
await Agent44.configure({
  publicKey: '…',
  onTokenExpired: async () => (await auth().currentUser?.getIdToken(true)) ?? null,
});
```

Resolving to null leaves the request refused. The token is kept with the user id, so `SecureIdentityStorage` keeps it out of backups too.

### Keep the signature out of backups (recommended with verification)

The SDK keeps the signature on the device so the user stays signed in. With your app's key, the user id and signature are enough to act as that user. By default they're in AsyncStorage, which device backups copy. To keep them in the iOS Keychain and the Android Keystore, wrap a secure store in `SecureIdentityStorage`. It puts only the user id and signature there; everything else stays in AsyncStorage.

With expo-secure-store:

```ts
import * as SecureStore from 'expo-secure-store';
import { Agent44, SecureIdentityStorage, type Agent44Storage } from '@agent44/react-native';

const keychain: Agent44Storage = {
  read: (key) => SecureStore.getItemAsync(`agent44.${key}`),
  write: (key, value) =>
    value === null
      ? SecureStore.deleteItemAsync(`agent44.${key}`)
      : SecureStore.setItemAsync(`agent44.${key}`, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
};

Agent44.configure({ publicKeyIos: '…', publicKeyAndroid: '…', storage: new SecureIdentityStorage({ secure: keychain }) });
```

With react-native-keychain:

```ts
import * as Keychain from 'react-native-keychain';

const keychain: Agent44Storage = {
  read: async (key) => {
    const item = await Keychain.getGenericPassword({ service: `agent44.${key}` });
    return item ? item.password : null;
  },
  write: async (key, value) => {
    if (value === null) await Keychain.resetGenericPassword({ service: `agent44.${key}` });
    else await Keychain.setGenericPassword('agent44', value, { service: `agent44.${key}`, accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  },
};
```

- **Existing installs keep working.** A user signed in by an earlier version is moved to the secure store on the next launch.
- **A reinstall starts signed out.** Keychain items outlive the app on iOS, so the SDK ignores what it finds there until this install has written it.
- **`logout()` clears both stores.** If the secure store can't delete, the SDK ignores what's left from then on.

---

## Everything you can open

Each of these is one line, called from any button or menu. They need `<Agent44Provider>` mounted, and resolve when the screen closes.

| What | Code |
|---|---|
| The chat (latest open conversation, or a new one) | `Agent44.openChat()` |
| Messenger (home, messages, help and updates tabs) | `Agent44.showMessenger()` |
| Start a new message | `Agent44.showNewConversation({ message })` |
| One conversation | `Agent44.showConversation(id)` |
| The user's conversations | `Agent44.showConversations()` |
| Help center | `Agent44.showHelpCenter()` |
| Search help | `Agent44.showHelpSearch()` |
| Ask AI a question | `Agent44.showAskAi({ question })` |
| One help article | `Agent44.showArticle('abc123def4')` |
| What's new (changelog) | `Agent44.showChangelog()` |
| One post | `Agent44.showPost(id)` |

The article id is the 10 characters after `/articles/` in the article's web address.

### Put a screen in your own tab

`<Agent44Embed>` draws one of these screens inside your own layout, a tab for example, instead of over your app. It has the SDK's look and no close button; what it opens (an article, the chat) still opens over your app, so keep `<Agent44Provider>` mounted around it. It draws nothing while the SDK is off.

```tsx
import { Agent44Embed } from '@agent44/react-native';

function HelpTab({ focused }: { focused: boolean }) {
  return <Agent44Embed route={{ name: 'helpCenter' }} active={focused} />;
}
```

`route` is any of `{ name: 'helpCenter' }`, `{ name: 'changelog' }`, `{ name: 'conversations' }`, `{ name: 'messenger' }`, `{ name: 'chat' }`… (`Agent44Route`). Pass `active={false}` while the tab isn't focused, so a chat stops checking for replies.

On tablets (600pt wide and more) the messenger has a navigation rail at the side and its home two columns, as in the Flutter SDK.

---

## Common tasks

### Show an unread messages badge

```tsx
import { useAgent44UnreadCount } from '@agent44/react-native';

function ChatButton() {
  const unread = useAgent44UnreadCount();
  return <Button title={unread > 0 ? `Messages (${unread})` : 'Messages'} onPress={() => Agent44.showMessenger()} />;
}
```

Outside components: `Agent44.unreadCount.value`, and `Agent44.unreadCount.subscribe(fn)`. `useAgent44Settings()` gives the messenger's settings from agent44 (name, brand colour, launcher position) once loaded, and `useAgent44Configured()` whether the SDK is on.

### React to what happens in the chat

`Agent44.events` reports the session loading, chats opening and closing, messages sent and received, pushes arriving while the app is open, and answers to pickers and fields:

```ts
const stop = Agent44.events.subscribe((event) => {
  switch (event.type) {
    case 'messageReceived':
      analytics.log('support_reply', { id: event.message.id });
      break;
    case 'pickerAnswered':
      analytics.log('picked', { [event.pickerId]: event.value });
      break;
    case 'chatClosed':
      void Agent44.refreshUnreadCount();
      break;
  }
});
```

`messageSent` fires once agent44 has the message. The chat shows a message the moment the user presses Send and sends it in the background, so there's a short gap between the two (longer when the phone is offline).

`Agent44.sessionId` is this device's session id. It changes on `logout`.

### Tag users and log what they do

Segments tag users. In agent44 they're **SDK segments**: your team can filter Users by them, and a push campaign or in-app message can target a saved filter that uses them. A user can have up to 50; a segment that isn't 1–64 of `a-z`, `0-9`, `-` and `_` rejects with an `Agent44ArgumentError`, and going past 50 with an `Agent44Error` (422).

```ts
await Agent44.setSegments(['vip', 'beta']);                    // adds
await Agent44.setSegments(['free'], { overwrite: true });      // replaces
```

Timeline events appear on the user's **Timeline** in the inbox. agent44 keeps each user's newest 500 and takes up to 60 a minute per user; `trackEvent` is best effort:

```ts
Agent44.trackEvent('Checkout failed', { data: { cart_items: 3 }, color: 'red' });
```

### Show messages in the chat

`showMessage` adds a message from your team to the chat. It stays on the device and is never sent to agent44. It can be text, a file, a GIF, audio, a picker (buttons), a field (a text box) or a carousel (cards). The user's answer to a picker or field is sent as their reply, and reported on `Agent44.events`.

```ts
Agent44.showMessage({
  type: 'picker',
  id: 'topic',
  text: 'What is it about?',
  choices: [
    { value: 'billing', label: 'Billing', icon: '💳' },
    { value: 'bug', label: "Something isn't working", icon: '🐞' },
  ],
});
```

To open every new chat with a greeting, pass `welcomeMessages` to `configure`:

```ts
Agent44.configure({ …, welcomeMessages: [{ type: 'text', text: 'Hi there 👋 What can we help you with?' }] });
```

### Workflows

Workflows you build in agent44 (**AI agent › Workflows**) are scripted conversations: messages, questions with choices, branches, then a handoff to the AI agent or your team. agent44 runs them; the chat only draws them, so most of it needs nothing from you:

- **A workflow that starts new chats** shows its greeting and question as soon as the user opens a new chat, with the question's choices as quick replies over the message box. Nothing is stored until the user taps one or types; then the conversation opens with the workflow's messages and goes on from their answer.
- **Quick replies** show for the newest question only, until it's answered. Typing a choice's label counts as tapping it.
- **An Email question** (a field with `format: 'email'`) opens the email keyboard with autofill. The address is saved on the user's profile, and agent44 emails it a link to confirm it.
- **Who's speaking:** a workflow speaks either as your AI agent (its face and the AI label) or under your workspace's name (an initials tile, never the AI label), as set in the workflow (`Message.senderKind`).

A workflow whose trigger is **Started by your app** runs when you call it with its **Id**, set in the workflow:

```ts
await Agent44.runWorkflow('onboarding'); // opens the chat on it
```

It runs in the user's open conversation, or a new one. An unknown id, a workflow that's turned off or one your plan doesn't include rejects with an `Agent44Error` with `statusCode` 404 (`isNotFound`); a conversation that's already in a workflow, 409.

### Show your team useful details about the user

```ts
await Agent44.setAttributes({ plan: 'pro', seats: 3 });
await Agent44.setAttributes({ trial: null }); // null removes an attribute
```

The SDK sends the platform, app version, build, OS version, device model and language itself. Send dates as `toISOString()`: a `Date` rejects with `Agent44ArgumentError`.

Using RevenueCat? If its App User ID isn't the same as your user id, send `revenuecat_app_user_id` so your team sees the user's subscriptions in the inbox.

### Let users attach photos and files

The chat's paperclip (a file) and photo buttons appear when you pass `pickAttachment`. It's called with `'photo'` or `'file'` and resolves to a file object (or `null` when cancelled). With Expo:

```ts
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

Agent44.configure({
  …,
  pickAttachment: async (kind) => {
    if (kind === 'photo') {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      const asset = result.canceled ? undefined : result.assets[0];
      return asset ? { uri: asset.uri, name: asset.fileName ?? 'photo.jpg', type: asset.mimeType, size: asset.fileSize } : null;
    }
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf', 'text/plain'] });
    const file = result.canceled ? undefined : result.assets[0];
    return file ? { uri: file.uri, name: file.name, type: file.mimeType, size: file.size } : null;
  },
});
```

With react-native-image-picker (photos) and @react-native-documents/picker (files) it's the same shape: `{ uri, name, type, size }`. Images, PDFs and text files up to 10 MB are accepted, up to 10 per message. On iOS add `NSPhotoLibraryUsageDescription` to your `Info.plist` (Expo: `expo-image-picker`'s config plugin does it).

### Start a message with some text already typed

```ts
Agent44.showNewConversation({ message: 'I have a problem with my order…' });
```

### Match your app's look

The screens take the brand colour from your agent44 settings and follow the device's light or dark mode. To change them:

```ts
Agent44.configure({
  …,
  theme: {
    brandColor: '#2F6BFF',          // instead of the dashboard's
    fontFamily: 'Inter',            // a font your app has loaded
    colorScheme: 'light',           // pin light or dark
    chatStyle: { bubbleRadius: 16, showTeamAvatars: false },
  },
  strings: { send: 'Envoyer', composerHint: 'Votre message…' }, // any text on the screens
});
```

Every string is in `defaultStrings`; text sizes follow the user's font size setting, and layouts flip for right-to-left languages.

#### Translations

The SDK ships English only: your app supplies the translations, through `strings`, for the languages it supports (pick them with your own i18n library at launch and pass them to `configure`). Leave a key out and its English stays. A template with a number can carry plural forms, ICU style, chosen by the device's language (`Intl.PluralRules`, else one/other):

```ts
strings: {
  minutesAgo: '{n, plural, one {vor # Minute} other {vor # Minuten}}',
  hoursAgo: '{n, plural, one {vor # Stunde} other {vor # Stunden}}',
  articleCount: '{n, plural, one {# Artikel} other {# Artikel}}',
  unreadConversations: '{n, plural, one {# ungelesen} other {# ungelesen}}',
},
```

`#` is the number; `=0`, `zero`, `one`, `two`, `few`, `many` and `other` are read. Errors are worded by what went wrong (`offline`, `errorRateLimited`, `errorServer`, `errorNotFound`, `errorUnauthorized`, `errorRejected`), never with the server's own English message.

### Links in messages and articles

The SDK opens a link from a message, an attachment, a help article or an update only when it's `https://`, `http://`, `mailto:` or `tel:`, or a deep link with one of the `deepLinkSchemes` you pass to `configure` (`deepLinkSchemes: ['myapp']`). Anything else (`intent:`, `javascript:`, `file:`, another app's scheme) does nothing and is logged. Links to your own help center's articles open in the SDK.

---

### Actions Ana asks the user to confirm

When a workspace lets Ana, the AI agent, take an action for a signed-in user (an AI data lookup marked "Changes something", such as cancelling a subscription), she never runs it by herself. She sends a confirm card in the chat, and the action runs only when the user taps Confirm. Typing "yes" never counts. The SDK's chat draws these cards for you and says it can, so there's nothing to do. Ana only offers actions to users proven by identity verification.

If you draw your own chat, declare the capability and answer the card yourself:

```ts
Agent44.client.conversations.capabilities.add('confirm_card');
const card = await Agent44.client.conversations.confirm(conversationId, messageId, true);
```

A 409 means the card was already answered, expired, or a teammate took over; `ConversationsApi.confirmRefusal(error)` gives you the card as it now stands.

### Start a chat from an in-app message

An in-app message's button (a modal, a banner or What's New) can be set to **Start a chat** in Engagement. Tapping it opens the chat on a new conversation, where Ana answers first while she's on for chat. The SDK handles it; there's nothing to set up.

## Update prompts and What's New

Force updates, recommended updates, What's New, announcements (modal, sheet or banner) and chat messages from a teammate are made in agent44's **Engagement** and shown by the SDK at launch: `<Agent44Provider>` fetches this launch's messages and shows the most important one (force update, recommended update, What's New, modal, chat, banner).

- **What's New** shows after an update: the SDK remembers the last launch's app version and sends it with the current one (`appInfo.appVersion` must be set).
- **Force updates** can't be closed and only show with a store page to send the user to: the link set in agent44, else (from the `bundleId` in `appInfo`) Google Play's page on Android or the App Store page Apple's lookup finds on iOS. Without one the force update is skipped and logged.
- The SDK sends the OS version (and on Android the API level) so an update this device can't install is left out.

- **Surveys** ask one question in a sheet: a 0 to 10 score (NPS), a star rating, a choice from your options or a written answer, with an optional comment. The SDK sends the answer and the results show on the campaign's page. A star rating can offer your store page afterwards to people who rated 4 or 5 and up (on iOS it opens on the review form).
- **Event triggers**: give a modal, banner or survey a trigger event in the dashboard and it waits for `Agent44.trackEvent('order_placed')` instead of showing at launch. Names are compared without case; each shows at most once per launch.
- **Deep link buttons**: a message's button can open a screen of your app (`myapp://sale/42`). agent44 only sends such a message to an app that lists the scheme in `deepLinkSchemes`.
- **"Turn on notifications" buttons**: pass `requestPushPermission` to `configure` (ask the system, give the token to `setPushToken`, resolve to whether it was allowed) and a message's button can ask at a moment you choose. Users who already allow notifications don't get the message.

Turn the automatic check off with `showInAppMessages: false`, and call `Agent44.checkInAppMessages()` yourself when you're ready. To draw a message yourself, pass `onInAppMessage: (message) => true` and report what happened with `Agent44.client.engagement.track(message.id, 'shown' | 'clicked' | 'dismissed')`.

---

## Push notifications (optional)

With push, users get a notification when your team or the AI agent replies (tapping it opens the conversation), and you can send push campaigns from agent44's **Engagement**. agent44 sends straight to Apple (APNs) for iOS and through Firebase Cloud Messaging for Android.

**1. In agent44:** open **Settings › Apps**, pick each app and set up **Push notifications**: your APNs `.p8` key for iOS, your Firebase service account for Android.

**2. In your app:** hand the SDK the device's push token. On **iOS that's the raw APNs device token** (not an Expo push token or an FCM token); on **Android, the FCM registration token**.

With expo-notifications (a development build, not Expo Go, for push):

```ts
import * as Notifications from 'expo-notifications';

const { status } = await Notifications.requestPermissionsAsync();
const token = await Notifications.getDevicePushTokenAsync(); // APNs on iOS, FCM on Android
await Agent44.setPushToken(token.data, { enabled: status === 'granted' });
Notifications.addPushTokenListener((t) => void Agent44.setPushToken(t.data));

// A tap: a reply opens its conversation, a campaign opens its link.
Notifications.addNotificationResponseReceivedListener((response) => {
  Agent44.handlePushTap(response.notification.request.content.data);
});
const last = Notifications.getLastNotificationResponse(); // the tap that launched the app
if (last) Agent44.handlePushTap(last.notification.request.content.data);

// While the app is open: keep the badge and the open conversation up to date.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const data = n.request.content.data;
    const show = Agent44.isAgent44Push(data) ? Agent44.handleForegroundPush(data) : true;
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});
```

With React Native Firebase (`@react-native-firebase/messaging`):

```ts
import { Platform } from 'react-native';
import messaging from '@react-native-firebase/messaging';

const status = await messaging().requestPermission();
const token = Platform.OS === 'ios' ? await messaging().getAPNSToken() : await messaging().getToken();
if (token) await Agent44.setPushToken(token, { enabled: status !== messaging.AuthorizationStatus.DENIED });

messaging().onNotificationOpenedApp((m) => Agent44.handlePushTap(m.data));
const initial = await messaging().getInitialNotification();
if (initial) Agent44.handlePushTap(initial.data);
messaging().onMessage((m) => Agent44.handleForegroundPush(m.data));
```

Good to know:

- `sandbox` (iOS only) defaults to `__DEV__`: development builds get sandbox pushes. Pass `{ sandbox: false }` for a release build you run from Xcode.
- A tap that launched the app waits up to 30 seconds for `configure` and `<Agent44Provider>`, so calling `handlePushTap` early is fine. It's dropped if the user signs out first.
- Campaign links can be an `https://` page or your app's own deep link (`myapp://…`), when you list its scheme in `deepLinkSchemes`. Pass `onOpenUrl` to route them yourself: `Agent44.handlePushTap(data, { onOpenUrl: (url) => router.push(url) })`.
- The SDK reads only the `a44_type`, `a44_conversation_id`, `a44_message_id`, `a44_url` and `a44_image` keys; notifications without `a44_type` are your own, and the handlers return `false` for them.
- **Images in campaigns** arrive as the notification's image (and as `a44_image` in its data). Android shows it by itself; iOS needs a notification service extension that downloads it ([Firebase's guide](https://firebase.google.com/docs/cloud-messaging/ios/send-image)). `Agent44.pushImageUrl(data)` gives you that address (`https://` only, else undefined) when you build notifications yourself.
- **Local-time campaigns**: the SDK registers the device's time zone and offset from UTC with its token, so a campaign set to "9:00 in each person's time zone" arrives at their 9:00.
- `Agent44.logout()` stops that user's notifications on the device.

---

## Data the SDK collects

Use this when you fill in the App Store's privacy labels and Google Play's Data safety form. It covers what the SDK itself sends; what your app passes to `identify`, `setAttributes` and `trackEvent` is up to you. This is a guide, not legal advice. The SDK writes nothing to the console in release builds.

**Sent automatically**

- **An anonymous id:** random, made on the device the first time the SDK runs, and sent with every request. `logout()` replaces it.
- **Device and app:** platform, app version and build (from `appInfo`), OS version, device model, the device's language and region (like `en-GB`), and the SDK's version. Sent at each launch.
- **OS version and, on Android, its API level** with each check for in-app messages, so an update this device can't install can be left out.
- **What the user does in the SDK's screens:** help articles opened, taps on "Talk to the team", and in-app messages shown, tapped or dismissed.

The SDK doesn't read an advertising id, location, contacts or the camera, sends no crash or performance data, and doesn't track users across other companies' apps.

**Only when your app provides it:** your user id and its signature, the profile you pass to `identify`, attributes, segments and timeline events, and the push token.

**What the user types or attaches:** chat messages, answers to pickers and fields, replies to in-app chat messages, attachments they choose (up to 10 MB each), ratings and their comments, help center searches and Ask AI questions, and an email address if they leave one on the chat's "Get the reply by email" card. That card shows at the end of a conversation waiting on your team when agent44 has no address for the user (`Conversation.askEmail`; turn it off in agent44's Settings › Inbox › Email for chat visitors), and agent44 emails the address a link to confirm it.

**Stored on the device** (AsyncStorage, keys starting with `agent44.`, unless you pass your own `storage`): the anonymous id, the user id and signature until `logout()`, the last launch's app version, the push token and who it was registered for, the ids of in-app messages seen or tapped, and messages the user sent that haven't reached agent44 yet (text and the ids of uploaded files) until they're sent or deleted. Messages you add with `showMessage` stay in memory.

**Where it goes:** over HTTPS to agent44 (`api.agent44.ai`), into your workspace. Ids and tokens go in headers or the request body, never in URLs. agent44 processes it on your behalf: see the [privacy policy](https://agent44.ai/privacy) and the [Data Processing Agreement](https://agent44.ai/dpa). Two exceptions: help articles load your help center's public web page in a web view (it gets no user id; it keeps its own anonymous visitor id for "Was this helpful?" and Ask AI on the page), and on iOS, when an update has no store link, the SDK asks Apple's public lookup (`itunes.apple.com`) for your App Store page with your bundle id and the user's region.

**App Store privacy labels.** Declare at least these as linked to the user, used for App Functionality, and not used for tracking:

| Category | Data type | What it is |
|---|---|---|
| Identifiers | Device ID | The anonymous id and the push token |
| Identifiers | User ID | Your user id, if you call `identify` |
| Contact Info | Name, Email Address, Phone Number | What you pass to `identify`, an email left on the chat's email card, or a field asks for |
| User Content | Customer Support | Chat messages and ratings |
| User Content | Photos or Videos, Other User Content | Attachments |
| Search History | Search History | Help center searches and Ask AI questions |
| Usage Data | Product Interaction | Articles opened, in-app messages shown and tapped, your `trackEvent` events |

**Google Play Data safety.** Collected, encrypted in transit, processed by agent44 for you (not sharing). For App functionality: Device or other IDs; Personal info (User IDs, Name, Email address, Phone number); Messages (Other in-app messages); Photos; Files and docs; App activity (App interactions, In-app search history, Other user-generated content). Add Developer communications if you send push campaigns.

---

## Error handling

| Call | Network or server error | Bad argument |
|---|---|---|
| `Agent44.identify` | Rejects with `Agent44Error` (the previous identity stays) | `Agent44ArgumentError` for a malformed profile or an attribute JSON can't carry |
| `Agent44.setAttributes` | Rejects with `Agent44Error` | `Agent44ArgumentError` for a value JSON can't carry (send a `Date` as `toISOString()`) |
| `Agent44.setSegments` | Rejects with `Agent44Error` | `Agent44ArgumentError` for a bad segment |
| `Agent44.runWorkflow` | Rejects with `Agent44Error` | `Agent44ArgumentError` for a blank id |
| `Agent44.trackEvent` | Never rejects (logged) | `Agent44ArgumentError` for an invalid name |
| `Agent44.logout`, `setPushToken`, `checkInAppMessages`, `refreshUnreadCount` | Never reject | |
| `Agent44.handlePushTap`, `handleForegroundPush`, `isAgent44Push` | Never throw | |
| `Agent44.openChat`, `show…`, `showMessage` | Never reject (screens show their own error) | |

- `Agent44Error`: anything about talking to agent44. `isNetworkError` when no answer came; otherwise `statusCode` (`isRateLimited` for 429, `isNotFound` for 404). A reply that isn't agent44's JSON (a Wi-Fi login page) is `Unexpected response` with its status. Its `message` is safe to show.
- `Agent44ArgumentError`: a mistake in the call. Nothing is sent; fix it in your code.
- `Agent44NotConfiguredError`: the SDK was used before `configure` finished. In development builds only; release builds log and skip the call (`Agent44.client` throws it in every build while `Agent44.isConfigured` is false).

**`configure` never stops a release build from starting.** A missing, secret or malformed key is logged, the SDK stays off for the launch, every call is safe, and the launcher hides; opening a screen shows "agent44 isn't set up" with what's wrong and, in development builds, how to get a key. A key agent44 refuses (401) at launch shows the same screen.

### Reporting SDK errors

Best-effort work fails quietly. To see those failures in release builds, pass `onError` and forward them to your crash reporter:

```ts
Agent44.configure({
  …,
  onError: (error, context) => {
    if (error instanceof Agent44Error && error.isNetworkError) return; // offline: expected
    Sentry.captureException(error, { tags: { agent44: context } });
  },
});
```

`context` is a stable name: `configure`, `ping`, `push_token`, `settings`, `unread_count`, `in_app_messages`, `tracking`, `storage` or `ask_ai`. It never gets message contents, tokens or signatures.

---

## Troubleshooting

- **Nothing opens when I call `openChat`.** Is `<Agent44Provider>` mounted? The console says so in development builds.
- **What's New never shows / help articles ignore the app version.** Pass `appInfo.appVersion`.
- **A force update is skipped.** It needs a store page: give it a link in agent44, or pass `appInfo.bundleId`.
- **`identify` fails with 401.** Your workspace enforces identity verification: pass a `signature`, or generate the secret first. See [Verify your users](#verify-your-users).
- **No paperclip in the chat.** Pass `pickAttachment`.
- **Tests that render the screens never go idle, or time out.** The screens move a little (messages rising in, the typing dots, Ana's eyes, loading placeholders), on the native driver. Set `agent44Motion.animate = false` (exported by the package) in your test setup to still them. With Reduce Motion on, nothing moves or scales and entrances are a short fade. The launcher's eyes blink three times after it appears, then stay still.
- **Pushes don't arrive on iOS.** The token must be the APNs device token (`getDevicePushTokenAsync()` or `getAPNSToken()`), not an Expo push token or an FCM token, and `sandbox` must match the build.

---

## Try the example app

```sh
cd example
npm install
npx expo start
```

Set `EXPO_PUBLIC_AGENT44_IOS_KEY` and `EXPO_PUBLIC_AGENT44_ANDROID_KEY` first (in `example/.env`).

---

## Advanced: build your own screens

`Agent44.client` is the headless client the screens are built on: every API, no UI.

```ts
const { conversations, help, engagement, users, devices, outbox } = Agent44.client;
const list = await conversations.list();
for await (const event of help.ask('How do I get a refund?')) {
  if (event.type === 'delta') append(event.text);
}
```

`ChatController` is the chat's state and behaviour (polling, paging, the outbox, pickers) without any drawing, if you want to draw the thread yourself.

---

## Not yet in this version

Compared with agent44 for Flutter 1.0.0:

- **Icons drawn with views.** They are Flutter's line icons, but drawn as rounded bars, rings and triangles rather than vector paths (the SDK has no SVG dependency): curves are short straight runs, and an icon in a colour with transparency darkens where its strokes overlap.
- **Running in a browser.** Expo web and react-native-web aren't supported or tested (the help center's article view needs `react-native-webview`, which has no web version). For a website, use the web messenger's script tag, or the Flutter SDK if your site is built with Flutter web.

---

## Other platforms

agent44 for [Flutter](https://github.com/agent44-ai/agent44-flutter), [iOS](https://github.com/agent44-ai/agent44-ios) and [Android](https://github.com/agent44-ai/agent44-android) talk to agent44 in the same way, so a user's conversations follow them across your apps.

---

## License

MIT, see [LICENSE](LICENSE).
