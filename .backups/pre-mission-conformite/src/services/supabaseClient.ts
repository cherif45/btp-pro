import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl =
  typeof import.meta !== 'undefined'
    ? String(import.meta.env?.VITE_SUPABASE_URL || '').trim()
    : '';
const supabaseAnonKey =
  typeof import.meta !== 'undefined'
    ? String(import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim()
    : '';

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      supabaseUrl.startsWith('https://') &&
      supabaseAnonKey.length > 20
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export interface SupabaseRuntimeStatus {
  configured: boolean;
  mode: 'supabase-live' | 'local-fallback';
  urlHost: string | null;
  missingEnvKeys: string[];
}

export function getSupabaseRuntimeStatus(): SupabaseRuntimeStatus {
  const configured = isSupabaseConfigured();
  let urlHost: string | null = null;
  if (supabaseUrl) {
    try {
      urlHost = new URL(supabaseUrl).host;
    } catch {
      urlHost = null;
    }
  }
  const missingEnvKeys: string[] = [];
  if (!supabaseUrl) missingEnvKeys.push('VITE_SUPABASE_URL');
  if (!supabaseAnonKey) missingEnvKeys.push('VITE_SUPABASE_ANON_KEY');

  return {
    configured,
    mode: configured ? 'supabase-live' : 'local-fallback',
    urlHost,
    missingEnvKeys,
  };
}
