# Faceplate

A plugin UI kit: skinnable web components for audio plugin UIs. One set of controls, bound once to
your plugin's parameters, drawn in any of six skins. No build step and no
dependencies: the whole library is one ES module.

**[Watch the 42-second showcase reel](media/showcase.mp4)** (recorded from the demo page, with its sound).

> **Status: 0.1, early.** Everything runs and is exercised by the demo page against
> the mock adapter. The JUCE, iPlug2, CLAP and choc adapters are written but have
> **not yet been verified inside a real host**. Treat them as starting points and
> please report what you find.

## The six skins

| | |
| --- | --- |
| **Studio**<br>![Studio skin](media/skin-studio.png) | **Machined 3D**<br>![Machined 3D skin](media/skin-machined.png) |
| **Pixel**<br>![Pixel skin](media/skin-pixel.png) | **Splat**<br>![Splat skin](media/skin-splat.png) |
| **Anime**<br>![Anime skin](media/skin-anime.png) | **Gothic**<br>![Gothic skin](media/skin-gothic.png) |

The demo page's **Save screenshots** button regenerates these, so a new skin gets its picture the same way.

## Why

WebView plugin UIs are now mainstream (JUCE 8, iPlug2, choc, CLAP hosts), and
everyone rebuilds the same things: a knob with fine-adjust and reset, gesture
begin/end so automation records properly, a spectrum view, a way to show
modulation. This kit is those things, done once, with the look kept separate so
it can be swapped.

## Try it

```bash
python3 tools/serve.py
```

Then open http://127.0.0.1:8731/. Or open `dist/demo.html` directly: it is the
same page with the library inlined, so it works from disk.

## Use it

```html
<div id="plugin">
  <pk-knob param="cutoff"></pk-knob>
  <span class="pk-label">Cutoff</span>
  <output class="pk-value" data-pk-value="cutoff"></output>

  <pk-pill param="mix" icon="mix"></pk-pill>
  <pk-switch param="bypass"></pk-switch>
  <pk-xy x="cutoff" y="res"></pk-xy>
  <pk-spectrogram></pk-spectrogram>
</div>

<script type="module">
  import { init } from "./src/kit.js";
  import { mock } from "./src/adapters/mock.js";

  const kit = init({
    root: document.querySelector("#plugin"),
    skin: "studio",
    adapter: mock(),
    params: {
      cutoff: { label: "Cutoff", default: 0.6, format: (v) => Math.round(20 * 1000 ** v) + " Hz" },
      res:    { label: "Resonance", default: 0.3 },
      mix:    { label: "Mix", default: 1 },
      bypass: { label: "Bypass", default: 0 },
    },
  });

  kit.setSkin("gothic"); // reskins every control at once
</script>
```

All parameter values are normalised, 0 to 1. `format` turns one into display text.

## Components

| Tag | What it is | Attributes |
| --- | --- | --- |
| `pk-knob` | Rotary control | `param` |
| `pk-fader` | Vertical fader | `param` |
| `pk-pill` | Tall pill slider with an animated icon, rubber-bands past its ends | `param`, `icon` (`mix`, `width`, `echo`) |
| `pk-switch` | Sliding on/off switch | `param` |
| `pk-xy` | Two-parameter pad with a trail | `x`, `y` |
| `pk-curve` | Filter response with a draggable node (low-pass model) | `x`, `y` |
| `pk-scope` | Waveform | |
| `pk-spectrum` | Spectrum, 40 log-spaced bands | |
| `pk-meter` | Stereo level meter with peak hold | |
| `pk-spectrogram` | Scrolling spectrogram, about six seconds | |
| `pk-ridge` | Waterfall of recent spectra | |

Every control supports drag, Shift for fine adjustment, double-click to reset,
arrow keys, and wheel when focused. `.pk-label` and `.pk-value` style the text
beside a control; an element with `data-pk-value="id"` is kept up to date.

## Skins

`studio`, `machined` (ray-marched 3D knobs), `pixel`, `splat` (Gaussian point
cloud knobs), `anime`, `gothic`. Switch with `kit.setSkin(name)`. Add a palette
skin with `kit.registerSkin`; see [docs/SKINS.md](docs/SKINS.md).

The pixel, anime and gothic skins look best with the Silkscreen, M PLUS Rounded 1c
and Pirata One fonts. The kit does not load fonts, because plugin WebViews are
often offline: bundle the ones you use.

## API

| Call | Purpose |
| --- | --- |
| `init({ params, adapter, root, skin, motion, idle })` | Start the kit. Returns `kit`. |
| `kit.get(id)` / `kit.shown(id)` | Target value / the animated value being drawn |
| `kit.set(id, v)` | Set a parameter as a full gesture (sent to the adapter) |
| `kit.on(fn)` | Listen to gestures: `fn(kind, id, value)` |
| `kit.onFrame(fn)` / `kit.onDraw(fn)` | Run code each frame before / after controls draw |
| `kit.setSkin(name)` | Switch skin |
| `kit.setOptions({ motion, idle, mod, freeze })` | `motion`: `spring`, `smooth`, `instant` |
| `kit.setModulation(id, v)` | Show where modulation has pushed a parameter; `null` clears |
| `kit.setSignal({ spectrum, scope, levels })` | Feed the signal views (see sizes on `kit.bands`, `kit.scopeLength`) |
| `kit.setMarker(hz)` | Vertical marker on `pk-spectrum` |
| `kit.stop()` / `kit.step(dt)` | Drive frames by hand, for tests and offline rendering |

## Adapters

An adapter is a small object: `{ connect({ ids, update }), begin(id), set(id, v), end(id) }`.
`update(id, v)` is how the host pushes a value into the UI.

| File | For | Verified in a host |
| --- | --- | --- |
| `adapters/mock.js` | Building and previewing in a browser | n/a |
| `adapters/juce.js` | JUCE 8 WebView, via `WebSliderRelay` | not yet |
| `adapters/iplug2.js` | iPlug2 WebView | not yet |
| `adapters/clap.js` | Any JSON message bridge (CLAP has no standard one) | not yet |
| `adapters/choc.js` | `choc::ui::WebView` bound functions | not yet |

## Working with Claude

[skills/faceplate/SKILL.md](skills/faceplate/SKILL.md) tells Claude how to
build a plugin UI with this kit from a parameter list. Copy the folder into your
project's `.claude/skills/`, or paste the file into a conversation.

## The showcase reel

The demo page has a **Record reel** button. It plays every skin for seven seconds
with scripted moves and records picture and sound into one video, in the browser.
When the page is served by `tools/serve.py` the file is saved to `media/`.

## Known gaps

- Host adapters are unverified (see Status).
- Custom skins are palettes plus flags; custom knob painters are not yet pluggable.
- One kit instance per page.
- No automated tests yet.

## Licence

MIT © kor3design.
