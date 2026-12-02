/**
 * An error from the agent44 API, or from talking to it.
 *
 * `message` is the server's own sentence (`{"error": "…"}`), safe to show to the user.
 * Calls that need an answer from agent44 reject with it for every network and HTTP
 * error: `isNetworkError` when no answer came (offline, a timeout), `statusCode`
 * otherwise, including a reply that isn't agent44's JSON (a captive portal's page),
 * which is "Unexpected response" with its status.
 */
export class Agent44Error extends Error {
  /** The HTTP status, or undefined when the request never got an answer. */
  readonly statusCode?: number;
  /** The underlying error for network failures. */
  override readonly cause?: unknown;
  /** The server's machine-readable reason (`{"code": "identity_token_expired"}`), when it gave one. */
  readonly code?: string;
  /** The error response's whole JSON object, when it was one (a 409 from a confirm card carries the card under `message`). */
  readonly body?: Record<string, unknown>;

  constructor(
    message: string,
    options: { statusCode?: number; cause?: unknown; code?: string; body?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'Agent44Error';
    this.statusCode = options.statusCode;
    this.cause = options.cause;
    this.code = options.code;
    this.body = options.body;
    Object.setPrototypeOf(this, Agent44Error.prototype);
  }

  /** The server rate-limited the request (429). */
  get isRateLimited(): boolean {
    return this.statusCode === 429;
  }

  /** The resource doesn't exist for this user (404). */
  get isNotFound(): boolean {
    return this.statusCode === 404;
  }

  /** The request never reached the server or timed out. */
  get isNetworkError(): boolean {
    return this.statusCode === undefined;
  }

  /** The signed-in user's sign-in token has expired (401 `identity_token_expired`). */
  get isTokenExpired(): boolean {
    return this.statusCode === 401 && this.code === 'identity_token_expired';
  }

  /** agent44 refused the app's public SDK key (401): mistyped, deleted, or from another environment. */
  get isInvalidKey(): boolean {
    return this.statusCode === 401 && this.message.includes('public SDK key');
  }

  override toString(): string {
    return this.statusCode === undefined ? `Agent44Error: ${this.message}` : `Agent44Error(${this.statusCode}): ${this.message}`;
  }
}

/** Thrown when the SDK is used before `Agent44.configure` has finished, or after it failed (dev builds only). */
export class Agent44NotConfiguredError extends Error {
  constructor() {
    super('Call Agent44.configure() before using the agent44 SDK.');
    this.name = 'Agent44NotConfiguredError';
    Object.setPrototypeOf(this, Agent44NotConfiguredError.prototype);
  }
}

/** A mistake in a call (a bad argument), which retrying can't fix. Like Dart's ArgumentError. */
export class Agent44ArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Agent44ArgumentError';
    Object.setPrototypeOf(this, Agent44ArgumentError.prototype);
  }
}
