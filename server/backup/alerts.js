import { PutMetricDataCommand } from '@aws-sdk/client-cloudwatch'
import { PublishCommand } from '@aws-sdk/client-sns'

export function sanitizeBackupError(error) {
  const code = String(error?.code || error?.name || 'backup_error').replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)
  const message = String(error?.message || 'Backup failed')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/(key|secret|token|password|credential)\s*[=:]\s*\S+/gi, '$1=[redacted]')
    .slice(0, 240)
  return { code, message }
}

export function createBackupAlerts(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  if (options.namespace && !options.cloudWatchClient) throw new Error('Dedicated alert CloudWatch client is required')
  if (options.snsTopicArn && !options.snsClient) throw new Error('Dedicated alert SNS client is required')
  const cloudWatch = options.cloudWatchClient ?? null
  const sns = options.snsClient ?? null

  async function event(type, details = {}) {
    const payload = {
      type,
      service: 'annur-masjid',
      environment: options.environment ?? 'unknown',
      at: new Date().toISOString(),
      runId: details.runId,
      backupDay: details.backupDay,
      litestream: details.litestream ? {
        status: details.litestream.status,
        checkedAt: details.litestream.checkedAt,
        latestObjectAt: details.litestream.latestObjectAt,
        pendingSyncSeconds: details.litestream.pendingSyncSeconds,
        thresholdSeconds: details.litestream.thresholdSeconds,
        errorCount: details.litestream.errorCount,
      } : undefined,
      csp: details.csp ? {
        directive: details.csp.directive,
        blockedSource: details.csp.blockedSource,
        documentOrigin: details.csp.documentOrigin,
        disposition: details.csp.disposition,
      } : undefined,
      error: details.error ? sanitizeBackupError(details.error) : undefined,
    }
    const message = JSON.stringify(payload)
    const deliveries = []
    if (sns && options.snsTopicArn) {
      deliveries.push(['sns', sns.send(new PublishCommand({ TopicArn: options.snsTopicArn, Message: message }))])
    }
    if (options.webhookUrl) {
      const url = new URL(options.webhookUrl)
      if (url.protocol !== 'https:') throw new Error('Backup alert webhook must use HTTPS')
      deliveries.push(['webhook', fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(options.webhookToken ? { authorization: `Bearer ${options.webhookToken}` } : {}) },
        body: message,
        signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
      }).then((response) => {
        if (!response.ok) throw new Error(`Backup alert webhook returned ${response.status}`)
      })])
    }
    if (deliveries.length === 0) return { delivered: false, reason: 'not-configured' }
    const results = await Promise.allSettled(deliveries.map(([, promise]) => promise))
    const channels = Object.fromEntries(deliveries.map(([name], index) => [name, results[index].status]))
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason)
    if (failures.length) throw new AggregateError(failures, 'One or more external alert deliveries failed')
    return { delivered: true, channels }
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

  async function litestreamLag(observation, dimensions = []) {
    if (!cloudWatch || !options.namespace) return { delivered: false, reason: 'not-configured' }
    await cloudWatch.send(new PutMetricDataCommand({
      Namespace: options.namespace,
      MetricData: [{
        MetricName: 'LitestreamReplicaLagSeconds',
        Unit: 'Seconds',
        Value: observation.pendingSyncSeconds ?? observation.thresholdSeconds + 1,
        Dimensions: dimensions,
      }],
    }))
    return { delivered: true }
  }

  return { event, snapshotAge, litestreamLag }
}
