---
name: faceplate
description: Build an audio plugin's WebView UI with Faceplate, the faceplate-plugin-ui-kit library (pk-knob, pk-fader, pk-pill, pk-switch, pk-xy, pk-curve, pk-scope, pk-spectrum, pk-meter, pk-spectrogram, pk-ridge) and wire it to JUCE 8, iPlug2, CLAP or choc. Use when asked for a plugin UI, a control panel for a synth or effect, or a new skin for this kit.
---

# Building a plugin UI with Faceplate

The kit is one ES module, `src/kit.js`, plus one adapter per framework in
`src/adapters/`. Do not hand-write canvas controls: compose the tags below.

## Steps

1. **List the parameters.** Give each an id, a label, a default (0..1) and a
   `format(v)` that turns the normalised value into display text. All values in
   the kit are normalised 0..1; the plugin does the real-unit mapping.
2. **Write the markup.** One tag per control inside a root element. Put a
   `<span class="pk-label">` and, if wanted, `<output class="pk-value" data-pk-value="id">`
   beside each control. Lay out with ordinary CSS grid or flex; the kit sizes
   each element but does not lay out the page.
3. **Call `init`** with `params`, `root`, `skin` and an adapter.
4. **Develop against `mock()`**, in a browser, before touching the plugin.
   Serve the folder (`python3 tools/serve.py`); module imports fail from file://.
5. **Swap in the real adapter** last. Parameter ids must match what the plugin
   exposes (JUCE: `WebSliderRelay` names; iPlug2: parameter index order).

## Choosing controls

| Need | Tag |
| --- | --- |
| Continuous value, most parameters | `<pk-knob param>` |
| Level, send, anything read as a height | `<pk-fader param>` or `<pk-pill param icon>` |
| On/off | `<pk-switch param>` (0 or 1) |
| Two linked values | `<pk-xy x y>` |
| Filter cutoff and resonance | `<pk-curve x y>` |
| Signal display | `pk-scope`, `pk-spectrum`, `pk-meter`, `pk-spectrogram`, `pk-ridge` |

## Feeding the signal views

The views draw whatever `kit.setSignal` was last given. Call it each frame from
`kit.onFrame`:

```js
kit.onFrame(() => kit.setSignal({
  spectrum,   // Float32Array(kit.bands), each 0..1, band i centred on kit.bandHz(i)
  scope,      // Float32Array(kit.scopeLength), each -1..1
  levels,     // [left, right], each 0..1
}));
```

In a plugin this data comes from the audio thread through the framework's own
channel (JUCE: an event from C++; iPlug2: `SCMFD`/`SAMFD` messages). Never block
the audio thread to produce it.

## Showing modulation

`kit.setModulation(id, value)` draws where an LFO or envelope has pushed a
parameter, next to where the user set it. Pass `null` to clear.

## Rules

- Never set a parameter by writing to the DOM. Use `kit.set(id, v)`, which sends
  begin, set and end to the host so automation records correctly.
- One `init` per page.
- Skins: `studio`, `machined`, `pixel`, `splat`, `anime`, `gothic`. New palettes
  go through `kit.registerSkin` (see `docs/SKINS.md`).
- The host adapters are unverified in real hosts as of 0.1. When wiring one, test
  a gesture, an automation write and a preset load, and say what you tested.
