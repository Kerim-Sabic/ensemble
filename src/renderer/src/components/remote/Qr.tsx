import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** The link as a QR code, drawn as one SVG path. Black on white in both themes, so every camera reads it. */
export function Qr({ text, size = 132, label = 'QR code to open Ensemble on your phone' }: { text: string; size?: number; label?: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    const count = qr.getModuleCount()
    let path = ''
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`
    return { d: path, n: count }
  }, [text])
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges" role="img" aria-label={label} className="shrink-0 rounded-[10px] bg-white">
      <path d={d} fill="#000" />
    </svg>
  )
}
