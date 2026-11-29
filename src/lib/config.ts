export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
export const isConfigured = (SUPABASE_URL.startsWith('https://') || SUPABASE_URL.startsWith('http://localhost')) && SUPABASE_ANON_KEY.length > 20;

/** Absolute link to a page of this app, e.g. appUrl('/f/123'). */
export function appUrl(path: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#${path}`;
}
