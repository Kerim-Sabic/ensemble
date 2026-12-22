import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'

// The Windows setup window (build/setup.nsh, build/setup-window.nsh): what must stay true so the one-click installer is
// crisp on high-DPI screens, readable, and does not touch the stock checks or silent updates. Reads the two files as text;
// the installer itself is never built or run here (scripts/visual/setup63.ps1 compiles a harmless preview and looks at it).
export default async function (c: Ctx): Promise<void> {
  const { check, same } = c
  const root = process.cwd()
  const hook = fs.readFileSync(path.join(root, 'build', 'setup.nsh'), 'utf8').replace(/\r\n/g, '\n')
  const win = fs.readFileSync(path.join(root, 'build', 'setup-window.nsh'), 'utf8').replace(/\r\n/g, '\n')
  const before = (a: string, b: string, text: string): boolean => text.indexOf(a) >= 0 && text.indexOf(b) > text.indexOf(a)

  // ───────────── the hook: the window is the one-click installer's only, never the uninstaller's ─────────────
  check('setup: the window is added only for the installer (not the uninstaller) and only in one-click mode', hook.split('\n!else\n').length === 2 && before('!ifdef BUILD_UNINSTALLER', '\n!else\n', hook) && !hook.split('\n!else\n')[0].includes('!include') && before('!ifdef ONE_CLICK', '!macro customHeader', hook.split('\n!else\n')[1]))
  check('setup: the installer declares DPI awareness, so Windows draws it crisp instead of stretching a small picture', /!macro customHeader\n((?!!macroend)[\s\S])*ManifestDPIAware true/.test(hook), hook)
  check('setup: the declaration comes with the window file, inside the same guarded macro', before('ManifestDPIAware true', '!include "${BUILD_RESOURCES_DIR}\\setup-window.nsh"', hook) && hook.split('ManifestDPIAware').length === 2)

  // ───────────── the stock checks and silent updates ─────────────
  const m = /!macro customCheckAppRunning\n([\s\S]*?)!macroend/.exec(win)?.[1] ?? ''
  const lines = m.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  // 8.6: the installer puts the new version in place as a whole (build/setup-swap.nsh); only the preview has the bare checks.
  same('setup: the window is skipped when silent, then the new version is put in place as a whole', lines, ['IfSilent +2', 'Call EnsembleWindow', '!ifdef ENSEMBLE_PREVIEW_SCALE', '!insertmacro IS_POWERSHELL_AVAILABLE', '!insertmacro _CHECK_APP_RUNNING', '!else', '!insertmacro ensembleSwapInstall', '!endif'])
  const swap = fs.readFileSync(path.join(root, 'build', 'setup-swap.nsh'), 'utf8').replace(/\r\n/g, '\n')
  const install = /!macro ensembleSwapInstall\n([\s\S]*?)\n!macroend/.exec(swap)?.[1] ?? ''
  const order = (...steps: string[]): boolean => steps.every((x, i) => install.indexOf(x) >= 0 && (i === 0 || install.indexOf(x) > install.indexOf(steps[i - 1])))
  const room = fs.readFileSync(path.join(root, 'build', 'setup-room.nsh'), 'utf8').replace(/\r\n/g, '\n')
  check('setup: the list of 35,000 files is gone through in a function, where it does not move the progress bar each time', /Function ensembleCheckList\n[\s\S]*GetFileAttributesExW[\s\S]*FunctionEnd/.test(room) && room.includes('Call ensembleCheckList') && !/insertmacro ensembleCheckList/.test(room + swap))
  check('setup: an app that was opened again is asked after before anything is closed, on both ways', order('  ens_close:\n  !insertmacro ensembleLeaveOpen', '!insertmacro _CHECK_APP_RUNNING', '  ens_stock:\n  !insertmacro ensembleLeaveOpen'))
  // Everything that leads to the way that removes the old version first (the label ens_stock).
  const ways = [...install.matchAll(/^.*\bens_stock\b.*$/gm)].map((x) => x[0].trim())
  same('setup: a new version that cannot be unpacked whole, or a busy folder, never costs the one that is there', [ways, order('!insertmacro ensembleUnpackNext', '!insertmacro ensembleWorks\n    StrCmp "$ensBeside$0" "yesyes" 0 ens_stock', 'Goto ens_keep', 'StrCmp $ensTries 0 ens_held', 'ens_held:\n  !insertmacro ensembleWorks\n  StrCmp $0 "" ens_stock', 'ens_keep:\n  !insertmacro ensembleKeep')], [
    ['StrCmp $0 0 0 ens_stock', 'StrCmp $0 "" ens_stock', 'StrCmp "$ensBeside$0" "yesyes" 0 ens_stock', 'StrCmp $0 "" ens_stock', 'StrCmp $0 "" ens_stock', 'ens_stock:'], true])
  check('setup: the app is told that it is watched only where its end can be seen', swap.split('" --first-start"').length === 2 && swap.split('"--first-start"').length === 2 && /ExecShellWaitEx\}[^\n]*\$\{ARGS\}\$\{WATCHED\}/.test(swap) && !/ExecShellAsUser\}[^\n]*WATCHED/.test(swap))
  check('setup: both stock checks keep their order when the app has to be closed', order('  ens_close:', '!insertmacro IS_POWERSHELL_AVAILABLE', '!insertmacro _CHECK_APP_RUNNING', '  ens_ready:'))
  check('setup: room is checked before unpacking, and everything is unpacked before the installed folder is moved', order('  ens_ready:', '!insertmacro ensembleSwapRoom', '!insertmacro ensembleUnpackNext\n  ${if} $ensReady == ""', '  ens_swap:', 'Rename "$INSTDIR" "$ensOld"', 'Rename "$ensNext" "$INSTDIR"'))
  check('setup: the way back is noted with Windows before the installed folder is moved, and taken away once the new one is there', order('!insertmacro ensembleWayBack', 'Rename "$INSTDIR" "$ensOld"', 'Rename "$ensNext" "$INSTDIR"', '!insertmacro ensembleNoWayBack'))
  check('setup: the way back is taken away in the person\'s own part of Windows, where it was noted, also when Ensemble is uninstalled', !/HKLM|SHELL_CONTEXT "\$\{ENSEMBLE_SIGN_IN/.test(swap) && swap.split('HKCU "${ENSEMBLE_SIGN_IN}" "!${PRODUCT_NAME}"').length === 3 && hook.split('\n!else\n')[0].includes('DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce" "!${PRODUCT_NAME}"'))

  // ───────────── no pretend progress, no extra steps ─────────────
  check('setup: the progress position is the stock installer\'s own: nothing sets, steps or animates it, and there is no timer', !/0x40[2-5A]|0x40a|SetTimer|nsDialogs::CreateTimer|Sleep /i.test(win.replace(/#.*$/gm, '')), 'a progress message or timer in setup-window.nsh')
  check('setup: no page, button or question is added', !/nsDialogs|MUI_PAGE|Page |CreateButton|MessageBox|ExecShell|Exec /.test(win.replace(/#.*$/gm, '')))

  // ───────────── high contrast and DPI ─────────────
  const code = win.replace(/#.*$/gm, '')
  const iHigh = code.indexOf('SystemParametersInfoW(i 66')
  // The first control the function makes (not the macro's text above it).
  const iFirstWindow = code.indexOf('CreateWindowExW', code.indexOf('Function EnsembleWindow'))
  check('setup: in Windows high-contrast mode the stock dialog is kept, before any custom control is made', iHigh > 0 && iHigh < iFirstWindow && /StrCmp \$1 1 done/.test(code.slice(iHigh, iHigh + 200)))
  check('setup: every size is scaled by the window\'s real DPI', /GetDpiForWindow/.test(code) && /MulDiv\(i \$\{left\}, i \$ensDpi, i 96\)/.test(code) && /MulDiv\(i \$\{height\}, i \$ensDpi, i 96\)/.test(code))
  check('setup: text sizes are in points (the system scales them), not fixed pixels', /CreateFont \$6 "Segoe UI" \$\{points\} \$\{weight\}/.test(code))

  // ───────────── type size, contrast, the bar ─────────────
  const labels = [...code.matchAll(/!insertmacro label "([^"]+)" (\d+) (\d+) (\d+) (\d+) ([0-9A-F]{6}) ([0-9A-F]{6})/g)].map((x) => ({ text: x[1], top: +x[2], height: +x[3], points: +x[4], light: x[6], dark: x[7] }))
  same('setup: three labels: product name, status, version', labels.map((l) => l.text), ['Ensemble', '$(installing)', 'Version ${VERSION}'])
  const lum = (hex: string): number => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
  const LIGHT = 'FBFAF7'
  const DARK = '090B10'
  check('setup: the status is at least 11 pt, the version at least 10 pt, the name 20 pt or more', labels[1].points >= 11 && labels[2].points >= 10 && labels[0].points >= 20, JSON.stringify(labels.map((l) => l.points)))
  check('setup: all text is at least 4.5:1 against its background, light and dark', labels.every((l) => ratio(l.light, LIGHT) >= 4.5 && ratio(l.dark, DARK) >= 4.5), labels.map((l) => `${l.text} ${ratio(l.light, LIGHT).toFixed(1)}/${ratio(l.dark, DARK).toFixed(1)}`).join(' '))
  check('setup: the text boxes leave room for two lines in longer translations', labels[1].height >= labels[1].points * 4 && labels[1].top + labels[1].height <= labels[2].top + 1, JSON.stringify(labels[1]))
  const fill = [...code.matchAll(/SendMessage \$ensTrack 0x409 0 0x([0-9A-F]+)/g)].map((x) => x[1].padStart(6, '0'))
  const track = [...code.matchAll(/SendMessage \$ensTrack 0x2001 0 0x([0-9A-F]+)/g)].map((x) => x[1].padStart(6, '0'))
  const rgb = (bgr: string): string => bgr.slice(4, 6) + bgr.slice(2, 4) + bgr.slice(0, 2)
  check('setup: the bar\'s fill is at least 3:1 against its track, light and dark', fill.length === 2 && track.length === 2 && [0, 1].every((i) => ratio(rgb(fill[i]), rgb(track[i])) >= 3), `${fill} ${track}`)
  const bar = /!insertmacro place \$ensPanel (\d+) (\d+) (\d+) (\d+)/.exec(code)
  check('setup: the progress bar is at least 8 px tall (at 100%) and sits inside the window', !!bar && +bar[4] >= 8 && +bar[2] + +bar[4] < 282 && +bar[1] + +bar[3] <= 440, bar?.[0])

  // ───────────── what a screen reader is given ─────────────
  const iStatus = code.indexOf('SendMessage $9 ${WM_SETTEXT} 0 "STR:Ensemble ${VERSION}: $(installing)"')
  check('setup: the stock status label (on the responsive thread) names the product, version and status, only in the custom layout', iStatus > iHigh && iStatus > 0)
  check('setup: that label is the stock one (control 1000 of the progress panel), not a new window', /GetDlgItem \$9 \$ensPanel 1000/.test(code))
}
