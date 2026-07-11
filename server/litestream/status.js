const REQUIRED_METRICS = [
  'litestream_txid',
  'litestream_sync_count',
  'litestream_sync_error_count',
]

function parseLabels(value) {
  const labels = {}
  for (const match of value.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)=("(?:\\.|[^"])*")/g)) {
    labels[match[1]] = JSON.parse(match[2])
  }
  return labels
}

export function parseLitestreamMetrics(text, databasePath) {
  const values = new Map()
  for (const line of String(text).split('\n')) {
    if (!line || line.startsWith('#')) continue
    const match = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s+(-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.exec(line.trim())
    if (!match) continue
    const labels = parseLabels(match[2] ?? '')
    if (labels.db && labels.db !== databasePath) continue
    const number = Number(match[3])
    if (!Number.isFinite(number)) continue
    values.set(match[1], (values.get(match[1]) ?? 0) + number)
  }
  for (const name of REQUIRED_METRICS) {
    if (!values.has(name)) throw new Error(`Litestream metric is missing: ${name}`)
  }
  return {
    txid: values.get('litestream_txid'),
    syncCount: values.get('litestream_sync_count'),
    errorCount: (values.get('litestream_sync_error_count') ?? 0)
      + (values.get('litestream_checkpoint_error_count') ?? 0)
      + (values.get('litestream_compaction_verify_error_count') ?? 0),
    walBytes: values.get('litestream_wal_size') ?? null,
  }
}

export function createLitestreamHealthTracker(options = {}) {
  const thresholdSeconds = Number(options.maxLagSeconds ?? 300)
  if (!Number.isSafeInteger(thresholdSeconds) || thresholdSeconds <= 0) {
    throw new Error('Litestream lag threshold must be a positive integer')
  }
  let prior = null
  let pendingSince = null
  let errorPending = false

  return {
    observe(metrics, now = Date.now()) {
      const checkedAt = new Date(now)
      if (Number.isNaN(checkedAt.getTime())) throw new Error('Litestream status time is invalid')
      if (prior) {
        const transactionAdvanced = metrics.txid > prior.txid
        const syncAdvanced = metrics.syncCount > prior.syncCount
        const newErrors = metrics.errorCount > prior.errorCount
        if (newErrors) errorPending = true
        else if (errorPending && syncAdvanced) errorPending = false
        if (syncAdvanced) pendingSince = null
        else if (transactionAdvanced && pendingSince == null) pendingSince = checkedAt.getTime()
      } else {
        if (metrics.errorCount > 0) errorPending = true
        if (metrics.txid > 0 && metrics.syncCount < 1) pendingSince = checkedAt.getTime()
      }
      const pendingSyncSeconds = pendingSince == null
        ? 0
        : Math.max(0, Math.floor((checkedAt.getTime() - pendingSince) / 1000))
      const status = errorPending
        ? 'error'
        : pendingSyncSeconds > thresholdSeconds ? 'stale' : 'healthy'
      prior = { txid: metrics.txid, syncCount: metrics.syncCount, errorCount: metrics.errorCount }
      return {
        status,
        checkedAt: checkedAt.toISOString(),
        pendingSyncSeconds,
        thresholdSeconds,
        localTxid: metrics.txid,
        syncCount: metrics.syncCount,
        errorCount: metrics.errorCount,
        walBytes: metrics.walBytes,
      }
    },
  }
}

function safeMetricsUrl(value) {
  const url = new URL(value ?? 'http://127.0.0.1:9090/metrics')
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/metrics') {
    throw new Error('Litestream metrics URL must be the loopback HTTP metrics endpoint')
  }
  return url
}

export function startLitestreamMonitor(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const tracker = createLitestreamHealthTracker({ maxLagSeconds: options.maxLagSeconds })
  const intervalMs = Number(options.intervalMs ?? 60_000)
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000) throw new Error('Litestream monitor interval is invalid')
  const url = safeMetricsUrl(options.metricsUrl)
  let previousStatus = null
  let stopped = false
  let inFlight = null

  async function notify(method, ...arguments_) {
    try {
      await options.alerts?.[method]?.(...arguments_)
    } catch (error) {
      options.onAlertError?.(error)
    }
  }

  async function runPoll() {
    if (stopped) return null
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 5000) })
      if (!response.ok) throw new Error(`Litestream metrics returned ${response.status}`)
      const metrics = parseLitestreamMetrics(await response.text(), options.databasePath)
      const observation = tracker.observe(metrics, options.now?.() ?? Date.now())
      await notify('litestreamLag', observation)
      if (observation.status !== previousStatus) {
        await notify('event', `litestream.replication_${observation.status}`, { litestream: observation })
      }
      previousStatus = observation.status
      return observation
    } catch (error) {
      await notify('event', 'litestream.observation_failed', { error })
      return { status: 'error' }
    }
  }

  function poll() {
    if (!inFlight) inFlight = runPoll().finally(() => { inFlight = null })
    return inFlight
  }

  const timer = setInterval(() => { void poll() }, intervalMs)
  timer.unref?.()
  if (options.immediate !== false) void poll()
  return { poll, stop() { stopped = true; clearInterval(timer) } }
}
