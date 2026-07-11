import { createBackupAlerts } from '../backup/alerts.js'
import { startLitestreamMonitor } from '../litestream/status.js'
import { resolveDatabasePath } from '../database/open.js'
import { CloudWatchClient } from '@aws-sdk/client-cloudwatch'
import { purposeCredentials } from '../security/aws-credentials.js'

const alertCredentials = process.env.BACKUP_CLOUDWATCH_NAMESPACE
  ? purposeCredentials(process.env, 'ALERT')
  : null

const alerts = createBackupAlerts({
  webhookUrl: process.env.BACKUP_ALERT_WEBHOOK_URL,
  webhookToken: process.env.BACKUP_ALERT_WEBHOOK_TOKEN,
  namespace: process.env.BACKUP_CLOUDWATCH_NAMESPACE,
  environment: process.env.RAILWAY_ENVIRONMENT_NAME,
  cloudWatchClient: alertCredentials ? new CloudWatchClient({ credentials: alertCredentials }) : null,
})

try {
  const monitor = startLitestreamMonitor({
    metricsUrl: process.env.LITESTREAM_METRICS_URL,
    databasePath: resolveDatabasePath(),
    maxLagSeconds: process.env.LITESTREAM_MAX_LAG_SECONDS ?? 300,
    intervalMs: 60_000,
    immediate: false,
    alerts,
  })
  const observation = await monitor.poll()
  monitor.stop()
  console.log(JSON.stringify(observation))
  if (observation.status !== 'healthy') process.exitCode = 2
} catch (error) {
  try {
    await alerts.event('litestream.observation_failed', { error })
  } catch {
    // The external scheduler still receives a failing exit code when alert delivery also fails.
  }
  console.error(JSON.stringify({ status: 'error', code: String(error?.name ?? 'litestream_status_error').slice(0, 80) }))
  process.exitCode = 1
}
