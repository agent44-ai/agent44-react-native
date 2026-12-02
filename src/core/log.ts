/** Where in the SDK a failure reported to `Agent44.configure({ onError })` happened. Stable snake-case names. */
export type Agent44ErrorContext =
  | 'configure'
  | 'ping'
  | 'push_token'
  | 'settings'
  | 'unread_count'
  | 'in_app_messages'
  | 'tracking'
  | 'storage'
  | 'ask_ai'
  | 'user_token';

/** Called for a failure the SDK recovered from: the error and where it happened. */
export type Agent44ErrorHandler = (error: unknown, context: Agent44ErrorContext) => void;

declare const __DEV__: boolean | undefined;

let releaseOverride: boolean | undefined;
let errorHandler: Agent44ErrorHandler | undefined;

/** Tests only: overrides whether this is a release build. */
export function setReleaseModeForTesting(release: boolean | undefined): void {
  releaseOverride = release;
}

/** Whether this is a release build (`__DEV__` false). */
export function isRelease(): boolean {
  if (releaseOverride !== undefined) return releaseOverride;
  return typeof __DEV__ !== 'undefined' ? !__DEV__ : false;
}

/**
 * Every line the SDK logs goes through here. Dev builds print it; release builds print
 * nothing, so nothing the SDK knows (links, event names, errors) reaches the device's log.
 */
export function sdkLog(message: string): void {
  if (isRelease()) return;
  // eslint-disable-next-line no-console
  console.log(message);
}

export function setSdkErrorHandler(handler: Agent44ErrorHandler | undefined): void {
  errorHandler = handler;
}

/**
 * A failure the SDK recovered from: logs `message` (nothing in release builds) and hands
 * `error` to the app's `onError`, in every build. The callback can't break the SDK.
 */
export function sdkError(context: Agent44ErrorContext, error: unknown, message: string): void {
  sdkLog(message);
  const handler = errorHandler;
  if (!handler) return;
  try {
    handler(error, context);
  } catch (e) {
    sdkLog(`agent44: the onError callback threw: ${String(e)}`);
  }
}
