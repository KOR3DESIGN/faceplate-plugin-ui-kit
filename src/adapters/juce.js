/**
 * JUCE 8 WebView adapter. Status: written against the JUCE 8 frontend API, not yet
 * verified in a host.
 *
 *   import * as Juce from "./juce/index.js";   // JUCE's juce-framework-frontend module
 *   init({ adapter: juce(Juce), ... });
 *
 * Each kit parameter id maps to a WebSliderRelay of the same name on the C++ side.
 * Pass { names: { kitId: "relayName" } } when they differ.
 */
export function juce(Juce, { names = {} } = {}) {
  const state = (id) => Juce.getSliderState(names[id] || id);
  return {
    connect({ ids, update }) {
      for (const id of ids) {
        const s = state(id);
        const push = () => update(id, s.getNormalisedValue());
        s.valueChangedEvent.addListener(push);
        push();
      }
    },
    begin: (id) => state(id).sliderDragStarted(),
    set: (id, v) => state(id).setNormalisedValue(v),
    end: (id) => state(id).sliderDragEnded(),
  };
}
