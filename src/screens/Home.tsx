import { useEffect, useState } from 'react'
import { C, F } from '../theme'
import { T, toBn } from '../i18n'
import { prayers as defaultPrayers, members, guidelines } from '../data/content'
import { SectionHeading } from '../components/SectionHeading'
import { api } from '../api'

export function Home() {
  const [prayers, setPrayers] = useState(defaultPrayers)
  const [jumuah, setJumuah] = useState('1:15')

  // Prayer times come from the dashboard-editable API; fall back to defaults.
  useEffect(() => {
    api
      .getPrayerTimes()
      .then((p) => {
        if (p.prayers?.length) setPrayers(p.prayers)
        if (p.jumuah) setJumuah(p.jumuah)
      })
      .catch(() => {})
  }, [])

  return (
    <div style={{ animation: 'fadeUp .25s ease' }}>
      {/* Hero / Bismillah */}
      <section
        className="hero"
        style={{
          textAlign: 'center',
          color: C.cream,
          backgroundImage:
            'radial-gradient(120% 90% at 50% 0%,#0f5c4a,#0a4034),linear-gradient(45deg,rgba(201,162,39,.08) 25%,transparent 25%,transparent 75%,rgba(201,162,39,.08) 75%)',
          backgroundSize: 'auto,24px 24px',
        }}
      >
        <div
          style={{
            margin: '0 auto',
            maxWidth: 320,
            border: '1.5px solid rgba(232,207,130,.5)',
            borderRadius: '46% 46% 10px 10px/78% 78% 10px 10px',
            padding: '22px 20px 18px',
            background: 'rgba(0,0,0,.12)',
          }}
        >
          <div style={{ fontFamily: F.arabicHead, fontSize: 29, lineHeight: 1.7, color: C.goldSoft, direction: 'rtl' }}>
            {T.bismillahAr}
          </div>
          <div style={{ fontSize: 11.5, color: 'rgba(246,240,226,.8)', marginTop: 8 }}>{T.bismillahBn}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, margin: '18px 0 10px' }}>
          <span style={{ height: 1, width: 44, background: 'rgba(232,207,130,.6)' }} />
          <span style={{ width: 8, height: 8, background: C.gold, transform: 'rotate(45deg)' }} />
          <span style={{ height: 1, width: 44, background: 'rgba(232,207,130,.6)' }} />
        </div>
        <div className="hero-name" style={{ fontFamily: F.ui, fontWeight: 700, lineHeight: 1.2, whiteSpace: 'pre-line' }}>
          {T.heroTitleBn}
        </div>
        <div style={{ fontSize: 13, color: 'rgba(246,240,226,.72)', margin: '10px auto 0', lineHeight: 1.6, maxWidth: 520 }}>
          {T.heroDesc}
        </div>
      </section>

      <div className="home-grid">
        {/* Prayer times */}
        <section style={{ padding: '20px 4px 6px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
            <div>
              <div style={{ fontFamily: F.ui, fontSize: 19, fontWeight: 700, color: C.green }}>{T.prayerTimes}</div>
              <div style={{ fontSize: 11, color: C.muted }}>{T.today}</div>
            </div>
            <span style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 19 }}>{T.prayerTimesAr}</span>
          </div>
          <div
            style={{
              background: C.card,
              border: '1px solid rgba(184,145,46,.3)',
              borderRadius: 14,
              overflow: 'hidden',
              boxShadow: '0 6px 18px rgba(15,92,74,.08)',
            }}
          >
            {prayers.map((p, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '12px 15px',
                  borderBottom: '1px solid rgba(15,92,74,.09)',
                  background: p.next ? 'rgba(184,145,46,.12)' : 'transparent',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: p.next ? C.gold : 'rgba(15,92,74,.25)',
                    flex: 'none',
                  }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: p.next ? '#8a6a12' : C.ink }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: C.muted2 }}>{p.note}</div>
                </div>
                <span style={{ fontFamily: F.arabic, color: C.goldInk, fontSize: 15 }}>{p.ar}</span>
                <div
                  style={{
                    width: 96,
                    textAlign: 'right',
                    fontWeight: 800,
                    fontSize: 14.5,
                    color: p.next ? '#8a6a12' : C.ink,
                  }}
                >
                  {p.period} {toBn(p.time)}
                </div>
              </div>
            ))}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 15px',
                background: C.green,
                color: C.goldSoft,
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 13 }}>{T.jumuahKhutbah}</span>
              <span style={{ fontWeight: 800, fontSize: 14 }}>দুপুর {toBn(jumuah)}</span>
            </div>
          </div>
        </section>

        {/* Leadership */}
        <section style={{ padding: '20px 4px 6px' }}>
          <SectionHeading ar={T.leadershipAr} title={T.leadership} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11, marginBottom: 11 }}>
            {[
              { role: T.president, ar: 'ر' },
              { role: T.secretary, ar: 'ك' },
            ].map((m, i) => (
              <div
                key={i}
                style={{
                  background: 'linear-gradient(180deg,#0f5c4a,#0a4034)',
                  color: C.cream,
                  borderRadius: 14,
                  padding: '16px 13px',
                  textAlign: 'center',
                  border: `1px solid ${C.gold}`,
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: '50%',
                    margin: '0 auto 9px',
                    background: 'rgba(232,207,130,.15)',
                    border: `1.5px solid ${C.gold}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: F.arabic,
                    fontSize: 21,
                    color: C.goldSoft,
                  }}
                >
                  {m.ar}
                </div>
                <div style={{ fontSize: 10.5, letterSpacing: '.4px', color: C.goldSoft }}>{m.role}</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2 }}>{T.nameTBA}</div>
              </div>
            ))}
          </div>
          <div className="members-grid">
            {members.map((mem, i) => (
              <div
                key={i}
                style={{
                  background: C.card,
                  border: '1px solid rgba(184,145,46,.28)',
                  borderRadius: 11,
                  padding: '11px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    flex: 'none',
                    background: 'rgba(15,92,74,.09)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: F.arabic,
                    color: C.green,
                    fontSize: 15,
                  }}
                >
                  {mem.ar}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: C.ink, lineHeight: 1.15 }}>{mem.role}</div>
                  <div style={{ fontSize: 11, color: C.muted2 }}>{mem.name}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Guidelines */}
        <section style={{ padding: '20px 4px 6px' }}>
          <SectionHeading ar={T.guidelinesAr} title={T.guidelines} />
          <div
            style={{
              background: C.card,
              border: '1px solid rgba(184,145,46,.28)',
              borderRadius: 14,
              padding: '6px 0',
              boxShadow: '0 6px 18px rgba(15,92,74,.06)',
            }}
          >
            {guidelines.map((g) => (
              <div key={g.n} style={{ display: 'flex', gap: 12, padding: '12px 15px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
                <span
                  style={{
                    flex: 'none',
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: 'rgba(184,145,46,.16)',
                    color: '#8a6a12',
                    fontWeight: 800,
                    fontSize: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {toBn(g.n)}
                </span>
                <span style={{ fontSize: 13, lineHeight: 1.6, color: C.ink2 }}>{g.text}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Contact */}
        <section style={{ padding: '20px 4px 30px' }}>
          <SectionHeading ar={T.contactAr} title={T.contact} />
          <div
            style={{
              background: C.card,
              border: '1px solid rgba(184,145,46,.28)',
              borderRadius: 14,
              overflow: 'hidden',
              boxShadow: '0 6px 18px rgba(15,92,74,.06)',
            }}
          >
            <div
              style={{
                height: 130,
                background: C.greenDeep,
                backgroundImage:
                  'linear-gradient(45deg,rgba(201,162,39,.14) 25%,transparent 25%,transparent 75%,rgba(201,162,39,.14) 75%)',
                backgroundSize: '22px 22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'rgba(232,207,130,.85)',
                fontSize: 11,
              }}
            >
              {T.mapPlaceholder}
            </div>
            <div style={{ padding: '14px 16px', fontSize: 13, lineHeight: 1.8, color: C.ink2 }}>
              <div>
                <strong style={{ color: C.green }}>{T.addressLabel}:</strong> {T.addressValue}
              </div>
              <div>
                <strong style={{ color: C.green }}>{T.phoneLabel}:</strong> {T.phoneValue}
              </div>
              <div>
                <strong style={{ color: C.green }}>{T.emailLabel}:</strong> {T.emailValue}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'center', marginTop: 18, fontFamily: F.arabicHead, color: C.green, fontSize: 19, direction: 'rtl' }}>
            {T.barakAr}
          </div>
          <div style={{ textAlign: 'center', fontSize: 11, color: C.muted2 }}>{T.barakBn}</div>
        </section>
      </div>
    </div>
  )
}
