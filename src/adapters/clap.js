/**
 * Message-bridge adapter for CLAP plugins (and anything else that talks to its
 * WebView with JSON messages). CLAP has no standard WebView protocol, so this
 * adapter does not assume one: you supply how to post a message and how to listen.
 *
 *   clap({
 *     post: (msg) => window.webkit.messageHandlers.plugin.postMessage(msg),
 *     listen: (handler) => { window.onPluginMessage = handler; },
 *   })
 *
 * Outgoing: { type: 'gesture_begin' | 'param_value' | 'gesture_end', id, value? }
 * Incoming: { type: 'param_value', id, value }  (value normalised 0..1)
 */
export function clap({ post, listen } = {}) {
  const send = post || ((msg) => window.parent.postMessage(msg, '*'));
  return {
    connect({ update }) {
      const handle = (msg) => { if (msg && msg.type === 'param_value') update(msg.id, msg.value); };
      if (listen) listen(handle);
      else window.addEventListener('message', (e) => handle(e.data));
    },
    begin: (id) => send({ type: 'gesture_begin', id }),
    set: (id, value) => send({ type: 'param_value', id, value }),
    end: (id) => send({ type: 'gesture_end', id }),
  };
}
