import { CloudWatchClient } from '@aws-sdk/client-cloudwatch'
import { SNSClient } from '@aws-sdk/client-sns'

import { purposeCredentials } from '../security/aws-credentials.js'
import { createBackupAlerts } from './alerts.js'

export function createRuntimeAlerts(env = process.env, options = {}) {
  const needsAws = Boolean(env.BACKUP_CLOUDWATCH_NAMESPACE || env.BACKUP_ALERT_SNS_TOPIC_ARN)
  const credentials = needsAws ? purposeCredentials(env, 'ALERT') : null
  const clientOptions = credentials ? {
    credentials,
    region: env.ALERT_AWS_REGION || env.AWS_REGION,
  } : null
  return createBackupAlerts({
    webhookUrl: env.BACKUP_ALERT_WEBHOOK_URL,
    webhookToken: env.BACKUP_ALERT_WEBHOOK_TOKEN,
    namespace: env.BACKUP_CLOUDWATCH_NAMESPACE,
    environment: env.RAILWAY_ENVIRONMENT_NAME,
    cloudWatchClient: clientOptions ? new CloudWatchClient(clientOptions) : null,
    snsTopicArn: env.BACKUP_ALERT_SNS_TOPIC_ARN,
    snsClient: clientOptions ? new SNSClient(clientOptions) : null,
    ...options,
  })
}
