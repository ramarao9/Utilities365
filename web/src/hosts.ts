const DATAVERSE_SUFFIXES = [
  '.dynamics.com', '.dynamics.cn', '.microsoftdynamics.us', '.microsoftdynamics.de', '.appsplatform.us'
]

export function isDataverseHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return DATAVERSE_SUFFIXES.some((suffix) => host.endsWith(suffix))
}
