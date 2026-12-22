import {createClient} from '@supabase/supabase-js'

export const supabaseUrl=(import.meta.env.VITE_SUPABASE_URL||'').trim()
export const supabasePublishableKey=(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||import.meta.env.VITE_SUPABASE_ANON_KEY||'').trim()
export const supabaseAnonKey=supabasePublishableKey
export const supabaseConfigured=!!supabaseUrl&&!!supabasePublishableKey

export const supabase=supabaseConfigured
  ? createClient(supabaseUrl,supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
  : null

export function requireSupabase(){
 if(!supabase)throw Error('尚未配置 Supabase。请复制 .env.example 为 .env.local，并填写 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY。')
 return supabase
}
