import type { D1Database } from '@cloudflare/workers-types';

export function uid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function now(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

/** Thin typed wrapper so callers don't need to cast manually. */
export async function queryOne<T>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  const result = await db.prepare(sql).bind(...params).first<T>();
  return result ?? null;
}

export async function queryMany<T>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  const result = await db.prepare(sql).bind(...params).all<T>();
  return result.results;
}

export async function execute(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<D1Result> {
  return db.prepare(sql).bind(...params).run();
}

export async function countRows(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<number> {
  const row = await db.prepare(sql).bind(...params).first<{ count: number }>();
  return row?.count ?? 0;
}
