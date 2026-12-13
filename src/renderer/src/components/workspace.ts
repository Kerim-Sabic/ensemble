export type Pin = { x: number; y: number; width: number; height: number; scroll?: { left: number; top: number } }
export type Recent = { folder: string; path: string; phone: boolean }

// Store only where to resume. Never cache file content or silently reopen a page.
export function recentFile(raw: string | null, folder: string): Recent | undefined {
  try {
    const value = JSON.parse(raw || 'null')
    if (folder && value?.folder === folder && typeof value.path === 'string' &&
      value.path.length <= 4096 && /\.(md|markdown|txt|html?)$/i.test(value.path) &&
      !/[:\x00-\x1f]/.test(value.path) && value.path.split(/[\\/]/).every((s: string) => s && s !== '..' && s !== '.'))
      return { folder, path: value.path, phone: value.phone === true }
  } catch { /* damaged local preferences */ }
}

export function pinAt(x: number, y: number, width: number, height: number): Pin {
  const percent = (offset: number, size: number) => Math.round(Math.min(1, Math.max(0, offset / Math.max(1, size))) * 100)
  return { x: percent(x, width), y: percent(y, height), width: Math.round(width), height: Math.round(height) }
}

export function feedbackDraft(file: string, message: string, pin?: Pin) {
  return [
    'Review ' + JSON.stringify(file) + '.',
    pin?.scroll && (pin.scroll.left || pin.scroll.top) ? 'Page scroll offset in pixels (left, top): ' + pin.scroll.left + ', ' + pin.scroll.top + '.' : '',
    pin && 'In the ' + pin.width + ' × ' + pin.height + ' px preview, look ' + pin.x + '% from the left and ' + pin.y + '% from the top of the visible area.',
    message.trim(),
  ].filter(Boolean).join('\n')
}
