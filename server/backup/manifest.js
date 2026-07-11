export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function publicEnvelope({ runId, backupDay, tier, prefix }) {
  return {
    formatVersion: 1,
    algorithm: 'AES-256-GCM',
    runId,
    backupDay,
    tier,
    prefix,
  }
}
