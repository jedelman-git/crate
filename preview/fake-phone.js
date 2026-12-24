/* Stands in for the phone so the screens can be tried in a computer browser. Not part of the app. */
(function () {
  const p = new URLSearchParams(location.search), send = (e, d) => setTimeout(() => window.onNative(e, JSON.parse(JSON.stringify(d))), 0);
  let user = {};
  const info = () => send('app', { version: 'preview', repo: 'you/crate', phone: 'Preview', night: p.has('dark'), gateOn: p.has('on'), problem: '' });
  const h = { ready() { info(); send('user', user); }, save(d) { user = d; }, checkUpdate() { send('update', { state: 'current', text: '', version: '' }); } };
  window.calls = [];
  window.Native = { call(n, j) { const d = JSON.parse(j); window.calls.push([n, d]); if (h[n]) h[n](d); } };
})();
