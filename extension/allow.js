// The DevTools commands Ensemble may run on a tab through this extension. Anything else is refused: no cookies,
// storage, network or file access through it. The app keeps the same list (src/main/hands/brave/protocol.ts),
// and a check makes sure the two agree.
export const CDP_ALLOWED = [
  'Page.enable',
  'Page.navigate',
  'Page.reload',
  'Page.getNavigationHistory',
  'Page.navigateToHistoryEntry',
  'Page.captureScreenshot',
  'Page.getLayoutMetrics',
  'Page.handleJavaScriptDialog',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.bringToFront',
  'Runtime.evaluate',
  'Input.dispatchMouseEvent',
  'Input.dispatchKeyEvent',
  'Input.insertText',
]

/** The DevTools events passed on to the app. */
export const CDP_EVENTS = ['Page.javascriptDialogOpening', 'Page.javascriptDialogClosed', 'Page.frameNavigated', 'Page.loadEventFired', 'Page.domContentEventFired']

/** What a person can type as a pairing code: 28 characters, spaces and dashes ignored. */
export function cleanCode(typed) {
  return String(typed || '').replace(/[\s-]+/g, '').toUpperCase()
}
