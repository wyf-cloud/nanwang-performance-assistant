import {createClient} from '@supabase/supabase-js'

export const supabaseUrl=(import.meta.env.VITE_SUPABASE_URL||'').trim()
export const supabaseAnonKey=(import.meta.env.VITE_SUPABASE_ANON_KEY||'').trim()
export const supabaseConfigured=!!supabaseUrl&&!!supabaseAnonKey

export const supabase=supabaseConfigured
  ? createClient(supabaseUrl,supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
  : null

export function requireSupabase(){
  if(!supabase)throw Error('尚未配置 Supabase。请复制 .env.example 为 .env.local，并填写 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY。')
  return supabase
}
