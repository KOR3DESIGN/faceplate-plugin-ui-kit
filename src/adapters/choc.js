/**
 * choc::ui::WebView adapter. Status: not yet verified in a host.
 *
 * choc exposes C++ functions to the page with webview.bind("name", fn), which
 * appear as global functions. Bind three functions on the C++ side and name them
 * here if you use different names:
 *
 *   choc({ set: "setParameter", begin: "beginGesture", end: "endGesture" })
 *
 * To push a host change into the UI, have C++ evaluate:
 *   window.pkUpdate("cutoff", 0.5)
 */
export function choc({ set = 'setParameter', begin = 'beginGesture', end = 'endGesture', update = 'pkUpdate' } = {}) {
  const call = (name, ...args) => { const fn = window[name]; if (typeof fn === 'function') fn(...args); };
  return {
    connect(ctx) { window[update] = (id, v) => ctx.update(id, v); },
    begin: (id) => call(begin, id),
    set: (id, v) => call(set, id, v),
    end: (id) => call(end, id),
  };
}
