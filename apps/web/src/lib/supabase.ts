import { createClient } from '@supabase/supabase-js';
import { createApi } from '@stock/shared';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

export const api = createApi(import.meta.env.VITE_API_URL ?? '', async () => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
});
