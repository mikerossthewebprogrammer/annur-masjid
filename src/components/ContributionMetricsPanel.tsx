import { C, F } from '../theme'
import { formatTk, toBn } from '../i18n'
import type { ContributionMetrics } from '../api'
import { CONTRIBUTION_STATUSES, STATUS_META } from '../dashboard/accountingUi'
import { ProgressBar } from './charts/ProgressBar'
import { Donut } from './charts/Donut'
import { GroupedBars } from './charts/GroupedBars'
import { LineChart } from './charts/LineChart'
import type { BarGroup } from './charts/GroupedBars'

const panel: React.CSSProperties = {
  background: C.card,
  border: '1px solid rgba(184,145,46,.28)',
  borderRadius: 14,
  boxShadow: '0 6px 18px rgba(15,92,74,.06)',
  padding: 15,
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={panel}>
      <h3 style={{ margin: '0 0 11px', fontFamily: F.ui, fontSize: 13, fontWeight: 800, color: C.green }}>{title}</h3>
      {children}
    </section>
  )
}

const toBars = (groups: ContributionMetrics['tiers'], label: (key: string | number) => string): BarGroup[] =>
  groups.map((group) => ({
    key: String(group.key),
    label: label(group.key),
    expected: group.expected,
    collected: group.collected,
    households: group.households,
  }))

// The five metric views, shared by the dashboard and the public page so both
// describe the year identically. Figures always cover the whole active roster,
// never the filtered list, so they stay stable while the user narrows below.
export function ContributionMetricsPanel({ metrics }: { metrics: ContributionMetrics }) {
  const slices = CONTRIBUTION_STATUSES
    .map((status) => ({
      key: status,
      label: STATUS_META[status].text,
      value: metrics.statuses[status] ?? 0,
      color: STATUS_META[status].chart,
    }))
    .filter((slice) => slice.value > 0 || slice.key === 'paid')

  return (
    <div style={{ display: 'grid', gap: 13, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', marginBottom: 14 }}>
      <Block title="আদায়ের অগ্রগতি">
        <ProgressBar collected={metrics.progress.collected} expected={metrics.progress.expected} label="এই বছরের চাঁদা" />
        <div style={{ display: 'flex', gap: 14, marginTop: 11, fontFamily: F.ui, fontSize: 11.5, color: C.muted, flexWrap: 'wrap' }}>
          <span>পরিবার: <strong style={{ color: C.ink }}>{toBn(metrics.progress.households)}</strong></span>
          <span>বকেয়া: <strong style={{ color: metrics.progress.outstanding > 0 ? C.danger : C.green }}>
            {formatTk(metrics.progress.outstanding)}
          </strong></span>
        </div>
      </Block>

      <Block title="অবস্থা অনুযায়ী পরিবার">
        <Donut slices={slices} centerLabel="পরিবার" centerValue={toBn(metrics.progress.households)} />
      </Block>

      <Block title="চাঁদার হার অনুযায়ী">
        <GroupedBars groups={toBars(metrics.tiers, (key) => `${formatTk(Number(key))} সিরিয়াল`)} />
      </Block>

      <Block title="বাড়ি অনুযায়ী">
        <GroupedBars groups={toBars(metrics.houses, (key) => String(key) || 'বাড়ি উল্লেখ নেই')} />
      </Block>

      <Block title="মাস অনুযায়ী আদায়">
        <LineChart points={metrics.monthly} />
      </Block>
    </div>
  )
}
