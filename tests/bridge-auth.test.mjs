import {describe,expect,it,vi} from 'vitest'
import {createBridgeAuthorizer} from '../tools/bridge-auth.mjs'

const settings={supabaseUrl:'https://fixture.supabase.co',publishableKey:'fixture-publishable-key'}
const activeUser={id:'user-123',email:'person@example.test'}

function response(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})}

describe('local browser bridge authorization',()=>{
 it('accepts a valid token only when its Supabase profile is active',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,status:'active'}]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).resolves.toEqual(activeUser)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(fetchMock.mock.calls[0][0]).toBe('https://fixture.supabase.co/auth/v1/user')
  expect(fetchMock.mock.calls[1][0]).toContain('/rest/v1/profiles?')
  expect(fetchMock.mock.calls[0][1].headers).toMatchObject({apikey:settings.publishableKey,authorization:'Bearer fixture-token'})
 })
 it('rejects requests without an access token before contacting Supabase',async()=>{
  const fetchMock=vi.fn()
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize(undefined)).rejects.toMatchObject({status:401})
  expect(fetchMock).not.toHaveBeenCalled()
 })
 it('rejects a valid session whose profile is disabled',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,status:'disabled'}]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403})
 })
 it('rejects accounts without a profile',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403})
 })
 it('fails closed when Supabase configuration is missing',async()=>{
  const fetchMock=vi.fn()
  const authorize=createBridgeAuthorizer({fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:503})
  expect(fetchMock).not.toHaveBeenCalled()
 })
 it('rejects an invalid or expired session',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response({message:'invalid'},401))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer expired-token')).rejects.toMatchObject({status:401})
  expect(fetchMock).toHaveBeenCalledTimes(1)
 })
})
