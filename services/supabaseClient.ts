import { createClient } from '@supabase/supabase-js';

// Load environment variables
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Check if environment variables are loaded
if (!supabaseUrl || !supabaseAnonKey) {
  // We log an error but don't throw, to allow the app to run in "offline/local" mode if config is missing
  console.warn('Supabase URL or Anon Key is missing. Leaderboard will be local-only.');
}

// A server that never answers must not hold up saving a score (it is stored locally after the upload try):
// every leaderboard request gives up after 8 s, and the score waits in pendingScores for the next sync.
const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? (AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined) });

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder',
  { global: { fetch: fetchWithTimeout } }
);
