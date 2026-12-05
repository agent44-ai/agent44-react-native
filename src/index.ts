/**
 * agent44 for React Native: in-app support chat, a help center with AI answers, in-app
 * messages, force updates, What's New and push notifications.
 *
 * Start with `Agent44.configure` and wrap your app in `<Agent44Provider>`; see the README.
 */
export { Agent44 } from './agent44';
export type { Agent44ConfigureOptions, Agent44Host, Agent44Sdk, AttachmentPicker, PickedFile } from './agent44';
export { Agent44Client, publicKeyProblem } from './client';
export type { Agent44ClientOptions, LocalMessage } from './client';
export { ConversationsApi } from './api/conversations';
export { DevicesApi } from './api/devices';
export { EngagementApi } from './api/engagement';
export { HelpApi } from './api/help';
export { UsersApi } from './api/users';
export { compareVersions, deviceAttributes, loadDeviceContext } from './core/device';
export type { Agent44AppInfo, DeviceContext } from './core/device';
export { Agent44ArgumentError, Agent44Error, Agent44NotConfiguredError } from './core/errors';
export { Agent44Http } from './core/http';
export type { FetchLike, UploadFile, XhrLike } from './core/http';
export { IdentityStore } from './core/identity';
export type { Agent44ErrorContext, Agent44ErrorHandler } from './core/log';
export { Emitter, Observable } from './core/observable';
export { AsyncStorageStorage, MemoryStorage, SecureIdentityStorage } from './core/storage';
export type { Agent44Storage } from './core/storage';
export { InAppMessageCoordinator } from './engagement/coordinator';
export type { InAppMessageHandler } from './engagement/coordinator';
export { resolveStoreLink } from './engagement/storeLink';
export { ChatController } from './messenger/chatController';
export type { ChatEntry } from './messenger/chatController';
export { MessageOutbox } from './messenger/outbox';
export type { OutboxSent, OutgoingAttachment, OutgoingMessage, OutgoingStatus } from './messenger/outbox';
export * from './models/content';
export * from './models/conversation';
export * from './models/doc';
export * from './models/engagement';
export type { Agent44Event } from './models/events';
export * from './models/help';
export * from './models/messenger';
export type { Agent44Company, Agent44EventColor, Agent44User } from './models/user';
export { DEFAULT_BRAND_COLOR, makePalette, resolveBrand } from './theme/theme';
export type { Agent44ChatStyle, Agent44Theme, Palette } from './theme/theme';
export { Agent44Provider } from './ui/Provider';
export { Agent44Embed } from './ui/Embed';
export type { Agent44EmbedProps } from './ui/Embed';
export { Agent44Launcher } from './ui/messenger/Launcher';
export type { Agent44LauncherProps } from './ui/messenger/Launcher';
export { useAgent44Configured, useAgent44Settings, useAgent44UnreadCount } from './ui/context';
export type { Agent44Route } from './ui/routes';
export { motionSwitch as agent44Motion } from './ui/motion';
export { defaultStrings } from './ui/strings';
export type { Agent44Strings } from './ui/strings';
export { sdkVersion } from './version';
