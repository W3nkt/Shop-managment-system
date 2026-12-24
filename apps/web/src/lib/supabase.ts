import { createClient } from '@supabase/supabase-js';
import { createApi, errorText, type Lang } from '@stock/shared';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

/** An error message in the language this device uses. */
export const say = (message: string) => errorText(message, (localStorage.getItem('lang') as Lang) || 'lo');

export const api = createApi(import.meta.env.VITE_API_URL ?? '', async () => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}, say);
