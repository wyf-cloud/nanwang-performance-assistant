import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import deviceIdentity from './device-identity.cjs'
const {deviceBindingMatches,readDeviceIdentity}=deviceIdentity

function failure(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

export function createBridgeAuthorizer({supabaseUrl, publishableKey, fetchImpl = globalThis.fetch, readDeviceIdentityImpl = readDeviceIdentity}) {
  const baseUrl = String(supabaseUrl || '').trim().replace(/\/+$/, '')
  const key = String(publishableKey || '').trim()
  const readIdentity = readDeviceIdentityImpl
  let deviceIdentityPromise
  let deviceIdentityReadAt=0

  return async function authorizeBridgeRequest(authorization) {
    if (!baseUrl || !key) throw failure(503, '本机桥接尚未配置 Supabase。请检查本机环境配置。')
    const match = typeof authorization === 'string' && authorization.match(/^Bearer\s+(.+)$/i)
    if (!match) throw failure(401, '请先登录平台。')

    const headers = {apikey: key, authorization: `Bearer ${match[1]}`, accept: 'application/json'}
    let authResponse
    try {
      authResponse = await fetchImpl(`${baseUrl}/auth/v1/user`, {headers, cache: 'no-store', signal: AbortSignal.timeout(10000)})
    } catch {
      throw failure(503, '暂时无法验证平台登录状态，请检查网络后重试。')
    }
    if (!authResponse.ok) throw failure(authResponse.status === 401 ? 401 : 503, authResponse.status === 401 ? '登录已失效，请重新登录。' : '暂时无法验证平台登录状态。')

    let user
    try { user = await authResponse.json() } catch { throw failure(503, 'Supabase 返回了无效的登录信息。') }
    if (!user || typeof user.id !== 'string' || !user.id) throw failure(401, '登录已失效，请重新登录。')

    const query = new URLSearchParams({select: 'id,role,status,access_starts_at,access_expires_at,device_cpu_serial,device_mac_addresses', id: `eq.${user.id}`})
    let profileResponse
    try {
      profileResponse = await fetchImpl(`${baseUrl}/rest/v1/profiles?${query}`, {headers, cache: 'no-store', signal: AbortSignal.timeout(10000)})
    } catch {
      throw failure(503, '暂时无法验证平台账号状态，请检查网络后重试。')
    }
    if (!profileResponse.ok) throw failure(503, '暂时无法验证平台账号状态。')

    let profiles
    try { profiles = await profileResponse.json() } catch { throw failure(503, 'Supabase 返回了无效的账号状态。') }
    const profile = Array.isArray(profiles) ? profiles.find(row => row?.id === user.id) : null
    if (profile?.status !== 'active') throw failure(403, '此账号当前未启用，无法操作南网浏览器。')
    const now = Date.now()
    const starts = profile.access_starts_at ? Date.parse(profile.access_starts_at) : null
    const expires = profile.access_expires_at ? Date.parse(profile.access_expires_at) : null
    if (starts !== null && (!Number.isFinite(starts) || now < starts)) throw failure(403, '此账号尚未到开始使用时间。')
    if (expires !== null && (!Number.isFinite(expires) || now >= expires)) throw failure(403, '此账号使用期限已到，请联系管理员续期。')
    if (profile.role !== 'admin') {
      if (!profile.device_cpu_serial || !Array.isArray(profile.device_mac_addresses) || profile.device_mac_addresses.length === 0) {
        throw failure(403, '该账号尚未绑定电脑，请联系管理员完成设备绑定。')
      }
      let identity
      try {
        if(!deviceIdentityPromise||Date.now()-deviceIdentityReadAt>60000){deviceIdentityReadAt=Date.now();deviceIdentityPromise=readIdentity()}
        identity = await deviceIdentityPromise
      } catch (error) { deviceIdentityPromise=undefined; throw failure(503, error?.message || '读取本机设备信息失败。') }
      if (!deviceBindingMatches({cpuSerial:profile.device_cpu_serial,macAddresses:profile.device_mac_addresses},identity)) throw failure(403, '设备绑定校验失败，此账号只能在登记的电脑上使用。')
    }
    return user
  }
}

export function readLocalSupabaseConfig(root = process.cwd(), environment = process.env) {
  const file = resolve(root, '.env.local')
  let values = {}
  try {
    const text = readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (!match) continue
      let value = match[2]
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
      values[match[1]] = value
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  return {
    supabaseUrl: environment.VITE_SUPABASE_URL || values.VITE_SUPABASE_URL || '',
    publishableKey: environment.VITE_SUPABASE_PUBLISHABLE_KEY || environment.VITE_SUPABASE_ANON_KEY || values.VITE_SUPABASE_PUBLISHABLE_KEY || values.VITE_SUPABASE_ANON_KEY || ''
  }
}
