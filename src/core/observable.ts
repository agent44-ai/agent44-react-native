/** A value that tells its listeners when it changes (like Flutter's ValueNotifier). */
export class Observable<T> {
  private listeners = new Set<(value: T) => void>();

  constructor(private current: T) {}

  get value(): T {
    return this.current;
  }

  set value(next: T) {
    if (Object.is(next, this.current)) return;
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  /** Calls `listener` with each new value. Returns a function that stops it. */
  subscribe(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/** A stream of events (like a Dart broadcast stream). */
export class Emitter<T> {
  private listeners = new Set<(event: T) => void>();
  private closed = false;

  /** Calls `listener` with each event. Returns a function that stops it. */
  subscribe(listener: (event: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: T): void {
    if (this.closed) return;
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (e) {
        // A listener's mistake never breaks the SDK or the other listeners.
        // eslint-disable-next-line no-console
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('agent44: an event listener threw', e);
      }
    }
  }

  get isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    this.closed = true;
    this.listeners.clear();
  }
}

declare const __DEV__: boolean | undefined;
