import { C, F } from '../theme'
import { T, toBn, formatTk } from '../i18n'
import { activities, projectRaised, projectGoal } from '../data/content'
import { SectionHeading } from '../components/SectionHeading'
import type { Screen } from '../types'

export function Activities({ go }: { go: (s: Screen) => void }) {
  const pct = Math.round((projectRaised / projectGoal) * 100)

  return (
    <div style={{ animation: 'fadeUp .25s ease' }}>
      <div className="screen-pad">
        <SectionHeading ar={T.activitiesAr} title={T.activities} />
        <div style={{ fontFamily: F.ui, fontSize: 16, fontWeight: 700, color: C.green, margin: '0 2px 10px' }}>
          {T.regularPrograms}
        </div>

        <div className="activities-grid">
          {activities.map((a, i) => (
            <div
              key={i}
              style={{
                background: C.card,
                border: '1px solid rgba(184,145,46,.28)',
                borderRadius: 14,
                overflow: 'hidden',
                boxShadow: '0 6px 18px rgba(15,92,74,.06)',
              }}
            >
              <div style={{ display: 'flex', height: '100%' }}>
                <div
                  style={{
                    flex: 'none',
                    width: 66,
                    background: 'linear-gradient(180deg,#0f5c4a,#0a4034)',
                    color: C.goldSoft,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '12px 6px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontFamily: F.ui, fontSize: 18, fontWeight: 700, lineHeight: 1 }}>{a.day}</div>
                  <div style={{ fontSize: 9, letterSpacing: '.3px', marginTop: 3 }}>{a.when}</div>
                </div>
                <div style={{ flex: 1, padding: '12px 13px', minWidth: 0 }}>
                  <div style={{ marginBottom: 4 }}>
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 800,
                        letterSpacing: '.3px',
                        color: '#8a6a12',
                        background: 'rgba(184,145,46,.16)',
                        padding: '2px 7px',
                        borderRadius: 20,
                      }}
                    >
                      {a.tag}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: C.ink, lineHeight: 1.2 }}>{a.title}</div>
                  <div style={{ fontSize: 12, color: '#7a7c6f', lineHeight: 1.5, marginTop: 3 }}>{a.desc}</div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Featured project */}
        <div
          style={{
            marginTop: 18,
            background: 'linear-gradient(150deg,#0f5c4a,#0a4034)',
            border: `1px solid ${C.gold}`,
            borderRadius: 16,
            padding: 22,
            color: C.cream,
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontSize: 9,
              fontWeight: 800,
              letterSpacing: '.5px',
              color: C.greenDeep,
              background: C.gold,
              padding: '3px 9px',
              borderRadius: 20,
            }}
          >
            {T.ongoingProject}
          </span>
          <div style={{ fontFamily: F.ui, fontSize: 21, fontWeight: 700, margin: '9px 0 4px' }}>{T.projectTitle}</div>
          <div style={{ fontSize: 12.5, color: 'rgba(246,240,226,.78)', lineHeight: 1.55, maxWidth: 560, margin: '0 auto' }}>
            {T.projectDesc}
          </div>
          <div style={{ margin: '13px auto 0', maxWidth: 560, height: 9, borderRadius: 20, background: 'rgba(0,0,0,.25)', overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#c9a227,#e8cf82)' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, margin: '6px auto 0', maxWidth: 560, color: 'rgba(246,240,226,.82)' }}>
            <span>{T.raised(formatTk(projectRaised))}</span>
            <span>{T.goal(formatTk(projectGoal))}</span>
          </div>
          <button
            onClick={() => go('donate')}
            style={{
              marginTop: 14,
              background: C.gold,
              color: C.greenDeep,
              border: 'none',
              borderRadius: 10,
              padding: '11px 24px',
              fontWeight: 800,
              fontSize: 14,
              cursor: 'pointer',
              fontFamily: F.ui,
            }}
          >
            {T.contributeNow}
          </button>
          <div style={{ fontSize: 10, marginTop: 6, color: 'rgba(246,240,226,.6)' }}>{toBn(pct)}% সম্পন্ন</div>
        </div>
      </div>
    </div>
  )
}
