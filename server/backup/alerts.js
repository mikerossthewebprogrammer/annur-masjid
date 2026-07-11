import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch'

export function sanitizeBackupError(error) {
  const code = String(error?.code || error?.name || 'backup_error').replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)
  const message = String(error?.message || 'Backup failed')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/(?:key|secret|token|password|credential)\s*[=:]\s*\S+/gi, '$1=[redacted]')
    .slice(0, 240)
  return { code, message }
}

export function createBackupAlerts(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const cloudWatch = options.cloudWatchClient ?? (options.namespace ? new CloudWatchClient({}) : null)

  async function event(type, details = {}) {
    const payload = {
      type,
      service: 'annur-masjid',
      environment: options.environment ?? 'unknown',
      at: new Date().toISOString(),
      runId: details.runId,
      backupDay: details.backupDay,
      error: details.error ? sanitizeBackupError(details.error) : undefined,
    }
    if (!options.webhookUrl) return { delivered: false, reason: 'not-configured' }
    const url = new URL(options.webhookUrl)
    if (url.protocol !== 'https:') throw new Error('Backup alert webhook must use HTTPS')
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(options.webhookToken ? { authorization: `Bearer ${options.webhookToken}` } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    })
    if (!response.ok) throw new Error(`Backup alert webhook returned ${response.status}`)
    return { delivered: true }
  }

  async function snapshotAge(seconds, dimensions = []) {
    if (!cloudWatch || !options.namespace) return { delivered: false, reason: 'not-configured' }
    await cloudWatch.send(new PutMetricDataCommand({
      Namespace: options.namespace,
      MetricData: [{
        MetricName: 'DailySnapshotAgeSeconds',
        Unit: 'Seconds',
        Value: Math.max(0, seconds),
        Dimensions: dimensions,
      }],
    }))
    return { delivered: true }
  }

  return { event, snapshotAge }
}
