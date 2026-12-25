export const corsHeaders={
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-nw-device-cpu, x-nw-device-macs, x-nw-device-session',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

export function json(data:unknown,status=200){
 return new Response(JSON.stringify(data),{status,headers:{...corsHeaders,'Content-Type':'application/json'}})
}

export function getBearer(request:Request){
 const value=request.headers.get('Authorization')||''
 return value.startsWith('Bearer ')?value.slice(7):''
}
