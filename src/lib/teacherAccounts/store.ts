/**
 * Where teacher accounts are kept. Server only.
 *   - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: Supabase.
 *   - not set, outside production: a local file, data/teacher-accounts.dev.json.
 *   - not set, in production: null, and the whole feature is off.
 */
import path from 'path';
import { memoryTeacherStore } from './memoryStore';
import { supabaseTeacherStore } from './supabaseStore';
import type { TeacherStore } from './types';

let override: TeacherStore | null | undefined;
let local: { file: string; store: TeacherStore } | undefined;

export function getTeacherStore(): TeacherStore | null {
  if (override !== undefined) return override;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return supabaseTeacherStore(url, key);
  if (process.env.NODE_ENV === 'production') return null;
  const file = path.join(process.cwd(), 'data', 'teacher-accounts.dev.json');
  if (local?.file !== file) local = { file, store: memoryTeacherStore(file) };
  return local.store;
}

/** For tests: use this store (or null for "feature off"); undefined goes back to normal. */
export function setTeacherStoreForTests(store: TeacherStore | null | undefined): void {
  override = store;
}
