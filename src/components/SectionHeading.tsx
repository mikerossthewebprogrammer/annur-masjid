import { C, F } from '../theme'

// The recurring "Arabic label above a bold green title" block, optionally centered.
export function SectionHeading({
  ar,
  title,
  center = true,
}: {
  ar: string
  title: string
  center?: boolean
}) {
  return (
    <div style={{ textAlign: center ? 'center' : 'left', marginBottom: 14 }}>
      <div style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 17 }}>{ar}</div>
      <div
        className="section-title"
        style={{ fontFamily: F.ui, fontWeight: 700, color: C.green }}
      >
        {title}
      </div>
    </div>
  )
}
