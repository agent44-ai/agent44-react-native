import type { Json } from './json';

/**
 * Splits newline-delimited JSON as it arrives, one object per line. Feed it the whole
 * text received so far (XMLHttpRequest's `responseText` grows with each progress event)
 * or chunks; it yields each complete line once. Lines that aren't JSON objects are
 * skipped, never fatal.
 */
export class NdjsonParser {
  private consumed = 0;
  private buffer = '';

  /** Takes the next chunk of text and returns the objects of the lines it completed. */
  push(chunk: string): Json[] {
    this.buffer += chunk;
    const out: Json[] = [];
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      const parsed = parseLine(line);
      if (parsed) out.push(parsed);
      newline = this.buffer.indexOf('\n');
    }
    return out;
  }

  /** Takes the whole text received so far (only the new part is read). */
  pushText(fullText: string): Json[] {
    if (fullText.length < this.consumed) return [];
    const chunk = fullText.slice(this.consumed);
    this.consumed = fullText.length;
    return this.push(chunk);
  }

  /** The stream ended: a last line without a newline still counts. */
  end(): Json[] {
    const rest = this.buffer;
    this.buffer = '';
    const parsed = parseLine(rest.replace(/\r$/, ''));
    return parsed ? [parsed] : [];
  }
}

function parseLine(line: string): Json | undefined {
  if (line.trim() === '') return undefined;
  try {
    const decoded: unknown = JSON.parse(line);
    return decoded !== null && typeof decoded === 'object' && !Array.isArray(decoded) ? (decoded as Json) : undefined;
  } catch {
    return undefined;
  }
}
