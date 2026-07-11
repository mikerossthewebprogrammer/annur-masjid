export function purposeCredentials(env, prefix) {
  const accessKeyId = env[`${prefix}_AWS_ACCESS_KEY_ID`]
  const secretAccessKey = env[`${prefix}_AWS_SECRET_ACCESS_KEY`]
  const sessionToken = env[`${prefix}_AWS_SESSION_TOKEN`]
  if (!accessKeyId || !secretAccessKey) throw new Error(`${prefix} dedicated AWS credentials are required`)
  return { accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) }
}
