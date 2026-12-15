// The mark on a tab an agent is working in: a soft glow at the edge of the page, and a small pill with the
// agent's colour, its name, what it is doing right now, and Stop. It lives in a closed shadow root so the page's
// styles cannot reach it, lets every click through except on the pill, and is hidden while the agent takes a
// picture of the page. Injected by background.js through the browser's DevTools connection.
//
// MARK_JS defines window.__ensembleMark(state): state is { agent, doing, color } to show or update the mark,
// null to remove it, or "hide" / "show" around a picture. Stop calls window.__ensembleStop, a binding the
// extension added to the tab.
export const MARK_JS = String.raw`(function () {
  if (window.__ensembleMark) return;
  var host = null, root = null, pill = null, nameEl = null, doingEl = null, dotEl = null, glow = null, current = null;
  var CSS = [
    ':host{all:initial}',
    '.glow{position:fixed;inset:0;pointer-events:none;z-index:2147483646;border-radius:0;',
    '  box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--c) 70%,transparent),inset 0 0 24px 2px color-mix(in srgb,var(--c) 30%,transparent),inset 0 0 90px 10px color-mix(in srgb,var(--c) 12%,transparent);',
    '  animation:breathe 2.8s ease-in-out infinite}',
    '@keyframes breathe{0%,100%{opacity:.75}50%{opacity:1}}',
    '.pill{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;pointer-events:auto;',
    '  display:flex;align-items:center;gap:10px;max-width:min(560px,calc(100vw - 32px));padding:7px 7px 7px 14px;',
    '  border-radius:999px;background:rgba(17,19,26,.86);color:#f3f4f7;backdrop-filter:blur(14px) saturate(1.4);',
    '  -webkit-backdrop-filter:blur(14px) saturate(1.4);box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 1px rgba(255,255,255,.08) inset;',
    '  font:500 12.5px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.005em;',
    '  animation:rise .28s cubic-bezier(.2,.8,.2,1)}',
    '@keyframes rise{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}',
    '.dot{width:8px;height:8px;border-radius:50%;background:var(--c);flex:none;box-shadow:0 0 0 0 color-mix(in srgb,var(--c) 55%,transparent);animation:pulse 1.8s ease-out infinite}',
    '@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--c) 55%,transparent)}100%{box-shadow:0 0 0 8px transparent}}',
    '.text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.name{font-weight:650}.sep{opacity:.45;margin:0 6px}.doing{opacity:.86}',
    '.brand{display:flex;align-items:center;gap:6px;opacity:.6;font-weight:600;font-size:11.5px;flex:none}',
    '.brand svg{width:13px;height:13px}',
    'button{all:unset;cursor:pointer;flex:none;display:flex;align-items:center;gap:6px;padding:6px 12px 6px 10px;border-radius:999px;background:#e5484d;color:#fff;font:600 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.25)}',
    'button::before{content:"";width:8px;height:8px;border-radius:2px;background:currentColor}',
    'button:hover{background:#f05a5f}button:active{transform:scale(.97)}button:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '@media (prefers-reduced-motion:reduce){.glow,.dot,.pill{animation:none}}'
  ].join('\n');
  function build() {
    host = document.createElement('ensemble-mark');
    host.setAttribute('aria-live', 'polite');
    root = host.attachShadow({ mode: 'closed' });
    // A constructed stylesheet still works on pages whose security policy forbids inline <style>.
    var style = null;
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch (e) {
      style = document.createElement('style');
      style.textContent = CSS;
    }
    glow = document.createElement('div');
    glow.className = 'glow';
    pill = document.createElement('div');
    pill.className = 'pill';
    pill.setAttribute('role', 'status');
    var brand = document.createElement('span');
    brand.className = 'brand';
    // Built element by element: pages with Trusted Types refuse innerHTML.
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    [[12, 8], [8, 15], [16, 15]].forEach(function (c) {
      var circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('cx', String(c[0]));
      circle.setAttribute('cy', String(c[1]));
      circle.setAttribute('r', '6');
      svg.appendChild(circle);
    });
    var word = document.createElement('span');
    word.textContent = 'Ensemble';
    brand.append(svg, word);
    dotEl = document.createElement('span');
    dotEl.className = 'dot';
    var text = document.createElement('span');
    text.className = 'text';
    nameEl = document.createElement('span');
    nameEl.className = 'name';
    var sep = document.createElement('span');
    sep.className = 'sep';
    sep.textContent = '·';
    doingEl = document.createElement('span');
    doingEl.className = 'doing';
    text.append(nameEl, sep, doingEl);
    var stop = document.createElement('button');
    stop.textContent = 'Stop';
    stop.title = 'Stop agents in this browser';
    stop.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      try { window.__ensembleStop && window.__ensembleStop('stop'); } catch (err) {}
    }, true);
    pill.append(brand, dotEl, text, stop);
    if (style) root.append(style);
    root.append(glow, pill);
  }
  function place() {
    var parent = document.documentElement || document.body;
    if (parent && host && host.parentNode !== parent) parent.appendChild(host);
  }
  function render() {
    if (!current) return;
    if (!host) build();
    host.style.setProperty('--c', current.color || '#7c5cff');
    nameEl.textContent = current.agent || 'An agent';
    doingEl.textContent = current.doing || 'Working here';
    place();
  }
  Object.defineProperty(window, '__ensembleMark', {
    configurable: true,
    value: function (state) {
      if (state === 'hide') { if (host) host.style.display = 'none'; return true; }
      if (state === 'show') { if (host) host.style.display = ''; return true; }
      if (!state) { current = null; if (host && host.parentNode) host.parentNode.removeChild(host); return true; }
      current = { agent: String(state.agent || '').slice(0, 40), doing: String(state.doing || '').slice(0, 120), color: /^#[0-9a-f]{3,8}$/i.test(state.color || '') ? state.color : '' };
      render();
      return true;
    }
  });
  // A page that replaces its whole body (a single-page app moving on) keeps the mark.
  new MutationObserver(function () { if (current && host && !host.isConnected) place(); }).observe(document.documentElement, { childList: true });
})()`
