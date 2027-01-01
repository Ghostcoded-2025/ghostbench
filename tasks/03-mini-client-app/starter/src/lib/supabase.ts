import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anon) {
  console.warn(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — set in .env (see .env.example)',
  )
}

export const supabase = createClient(url ?? 'https://placeholder.supabase.co', anon ?? 'placeholder-anon-key')