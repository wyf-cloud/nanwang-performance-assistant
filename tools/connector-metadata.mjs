// Display metadata only. Authorization must continue to validate the Supabase session.
export function connectorMetadata(environment = process.env) {
 const value = typeof environment.NW_CONNECTOR_VERSION === 'string' ? environment.NW_CONNECTOR_VERSION.trim() : ''
 const version = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value) ? value : null
 return {
  product: 'nanwang-connector',
  connectorVersion: version,
  managed: version !== null && environment.NW_CONNECTOR_MANAGED === '1'
 }
}
