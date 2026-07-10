import { C, F } from '../theme'
import { T } from '../i18n'
import { activities } from '../data/content'
import { SectionHeading } from '../components/SectionHeading'

export function Activities() {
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
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              maxWidth: 560,
              margin: '16px auto 0',
              padding: '13px 15px',
              textAlign: 'left',
              border: '1px solid rgba(232,207,130,.34)',
              borderRadius: 12,
              background: 'rgba(246,240,226,.08)',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 34,
                height: 34,
                flex: 'none',
                display: 'grid',
                placeItems: 'center',
                border: '1px solid rgba(232,207,130,.6)',
                borderRadius: '50%',
                color: C.goldSoft,
                fontSize: 17,
              }}
            >
              ◷
            </span>
            <span>
              <strong style={{ display: 'block', color: C.goldSoft, fontSize: 13 }}>{T.fundraisingNotStarted}</strong>
              <span style={{ display: 'block', marginTop: 2, color: 'rgba(246,240,226,.67)', fontSize: 11.5, lineHeight: 1.45 }}>
                {T.fundraisingStatusDesc}
              </span>
            </span>
          </div>
          <div style={{ fontSize: 10.5, marginTop: 10, color: 'rgba(246,240,226,.56)' }}>{T.projectDetailsComing}</div>
        </div>
      </div>
    </div>
  )
}
