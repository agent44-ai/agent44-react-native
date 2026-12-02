import type { Message } from './conversation';

/**
 * Something that happened in the SDK, from `Agent44.events`:
 *
 * ```ts
 * Agent44.events.subscribe((event) => {
 *   if (event.type === 'messageReceived') analytics.log('support_reply', event.message.id);
 * });
 * ```
 */
export type Agent44Event =
  /** The SDK reached agent44 for this session: after the launch ping, `identify` or `logout`. */
  | { type: 'sessionLoaded'; sessionId: string; userId?: string }
  /** A chat screen opened. `conversationId` is undefined for a new conversation. */
  | { type: 'chatOpened'; conversationId?: string }
  | { type: 'chatClosed'; conversationId?: string }
  /** agent44 has the user's message. */
  | { type: 'messageSent'; conversationId: string; message: Message }
  /** A reply from the team or the AI agent arrived while a chat was open. */
  | { type: 'messageReceived'; conversationId: string; message: Message }
  /** An agent44 notification arrived while the app was open (`handleForegroundPush`). */
  | { type: 'pushReceived'; data: Record<string, unknown> }
  /** The user chose an answer in a picker. */
  | { type: 'pickerAnswered'; pickerId: string; value: string; label: string }
  /** The user answered a field. */
  | { type: 'fieldSubmitted'; fieldId: string; value: string };
