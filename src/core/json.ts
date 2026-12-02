// Small, forgiving readers for API JSON: a missing or wrongly typed field becomes
// undefined (or the given fallback) instead of a crash, so a server that adds or
// changes a field never breaks an app. Mirrors agent44-flutter's lib/src/core/json.dart.

export type Json = Record<string, unknown>;

export const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
export const strOr = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
export const integer = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined;
export const bool = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : fallback);
export const obj = (value: unknown): Json | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined;

export function list<T>(value: unknown, read: (json: Json) => T | undefined | null): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    const json = obj(item);
    if (!json) continue;
    const parsed = read(json);
    if (parsed !== undefined && parsed !== null) out.push(parsed);
  }
  return out;
}

export const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/** A Date from an ISO string, or undefined. */
export function date(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}
