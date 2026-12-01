/**
 * Mock adapter: no plugin behind it. Use it to build and preview a UI in a browser.
 *   mock({ onCall(kind, id, value) })   kind is 'begin' | 'set' | 'end'
 * The returned object also has push(id, value) to simulate the host changing a
 * parameter (automation, preset load).
 */
export function mock({ onCall } = {}) {
  let update = null;
  const call = (kind) => (id, v) => { if (onCall) onCall(kind, id, v); };
  return {
    connect(ctx) { update = ctx.update; },
    begin: call('begin'),
    set: call('set'),
    end: call('end'),
    push(id, v) { if (update) update(id, v); },
  };
}
