/**
 * iPlug2 WebView adapter. Status: written against iPlug2's WebView UI message
 * functions, not yet verified in a host.
 *
 * iPlug2 addresses parameters by index. By default the kit's parameter order is
 * used; pass { index: { kitId: paramIdx } } to map explicitly.
 */
export function iplug2({ index } = {}) {
  let idx = index || {}, byIdx = {};
  const w = window;
  return {
    connect({ ids, update }) {
      if (!index) ids.forEach((id, i) => { idx[id] = i; });
      for (const id in idx) byIdx[idx[id]] = id;
      const prev = w.SPVFD;
      // SPVFD: "send parameter value from delegate", called by iPlug2 when the host changes a value
      w.SPVFD = (paramIdx, value) => {
        if (byIdx[paramIdx] != null) update(byIdx[paramIdx], value);
        if (typeof prev === 'function') prev(paramIdx, value);
      };
    },
    begin: (id) => w.BPCFUI && w.BPCFUI(idx[id]),
    set: (id, v) => w.SPVFUI && w.SPVFUI(idx[id], v),
    end: (id) => w.EPCFUI && w.EPCFUI(idx[id]),
  };
}
