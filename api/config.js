// What the page needs to sign people in (a Vercel Function). Both values are public by design:
// the anon key only reaches what the database's row level security lets each person see
// (supabase/schema.sql). Without them, accounts stay switched off and the page works as before.
export function config() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_ANON_KEY || '').trim();
  const on = /^https:\/\/[\w.-]+$/.test(url.replace(/\/+$/, '')) && key.length > 20;
  return { supabaseUrl: on ? url.replace(/\/+$/, '') : '', supabaseAnonKey: on ? key : '' };
}

export const GET = () => Response.json(config(), { headers: { 'cache-control': 'public, max-age=300' } });
