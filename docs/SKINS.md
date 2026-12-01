# Skins

A skin is a palette, a drawing mode and a few flags. Every component reads the
same skin object each frame, which is why one call reskins everything.

```js
kit.registerSkin("amber", {
  name: "Amber",          // shown in UIs
  mode: "line",           // "line" (vector), "pixel" (coarse grid), "blob" (soft additive dots)
  acc: "#ffb000",         // value colour
  mod: "#00d0ff",         // modulation colour
  dim: "#3a2f18",         // unlit / grid
  track: "#1c170c",       // slider tracks
  body: "#4a3f28",        // knob and cap bodies
  fg: "#fff3d6",          // pointers, thumbs, text on controls
  hot: "#ff4b2b",         // meter top
  ok: "#9be36b",          // meter bottom
  well: "#0c0a05",        // background of the signal views
  map: ["#0c0a05", "#5a3b00", "#ffb000", "#fff3d6"],  // spectrogram ramp, low to high
});
kit.setSkin("amber");
```

Optional flags:

| Flag | Effect |
| --- | --- |
| `led: true` | Segmented bars and square shapes (as in `machined`) |
| `ink: true` | Thick outlines in the `fg` colour (as in `anime`) |
| `goth: true` | Pointed arches, diamonds and spires (as in `gothic`) |
| `knob: "gl3d" \| "splat" \| "anime" \| "goth"` | Use one of the built-in knob painters instead of the vector knob |

The faceplate itself (background, border, fonts) is CSS on the root element:

```css
.pk-root[data-pk-skin="amber"] { --p-bg: #14100a; --p-fg: #fff3d6; --p-dim: #a08a5a; --p-line: #3a2f18; }
```

Not yet possible without editing `src/kit.js`: supplying your own knob painter.
That is the next thing planned for the skin API.
