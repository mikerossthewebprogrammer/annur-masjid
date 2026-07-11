import { KMSClient } from '@aws-sdk/client-kms'
import { S3Client } from '@aws-sdk/client-s3'
import { pathToFileURL } from 'node:url'

import { restoreCommittedBackup } from '../backup/restore.js'
import { resolveDatabasePath } from '../database/open.js'

function usageError(message) {
  throw new Error(`${message}\nUsage: npm run restore -- --bucket BUCKET --prefix snapshots/TIER/YYYY-MM-DD/RUN_ID --target /safe/new.sqlite --kms-key-id KMS_ARN [--region REGION]`)
}

export function parseRestoreArguments(argv) {
  const values = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--force') usageError('--force is intentionally unsupported')
    if (!argument.startsWith('--')) usageError(`Unexpected argument: ${argument}`)
    const name = argument.slice(2)
    if (!['bucket', 'prefix', 'target', 'kms-key-id', 'region', 'max-database-bytes'].includes(name)) {
      usageError(`Unknown option: ${argument}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) usageError(`Missing value for ${argument}`)
    if (values[name]) usageError(`Duplicate option: ${argument}`)
    values[name] = value
    index += 1
  }
  for (const name of ['bucket', 'prefix', 'target', 'kms-key-id']) {
    if (!values[name]) usageError(`--${name} is required`)
  }
  if (values['max-database-bytes']) {
    const maximum = Number(values['max-database-bytes'])
    if (!Number.isSafeInteger(maximum) || maximum <= 0) usageError('--max-database-bytes must be a positive integer')
    values.maxDatabaseBytes = maximum
  }
  return values
}

export async function runRestoreCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseRestoreArguments(argv)
  const clientOptions = args.region ? { region: args.region } : {}
  const result = await restoreCommittedBackup({
    bucket: args.bucket,
    prefix: args.prefix,
    targetPath: args.target,
    livePath: resolveDatabasePath(env),
    expectedKmsKeyId: args['kms-key-id'],
    maxDatabaseBytes: args.maxDatabaseBytes,
    s3Client: new S3Client(clientOptions),
    kmsClient: new KMSClient(clientOptions),
  })
  return {
    status: 'verified',
    formatVersion: result.formatVersion,
    prefix: result.prefix,
    recoveryPoint: result.recoveryPoint,
    targetPath: result.targetPath,
    validation: result.validation,
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    console.log(JSON.stringify(await runRestoreCli()))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
