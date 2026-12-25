# cosmic-seasons

Snow for the holidays, in two places:

- **A Claude Code mod**: snow falls behind your conversation in the Claude desktop app, from 1 December to 7 January.
- **A web library**: the same snow over any element of a website, as a web component, a React component or a Svelte action.

In both, the snow piles up and you can play with it:

- Move the pointer through the snow to dig it; crumbs fly up.
- Fling the pointer through the air and the blizzard turns with it.
- Press on the snow to scoop a snowball, drag it along the snow to grow it, let go to throw it.
- Drop a ball gently onto a bigger one to stack it. A stack on a big enough base becomes a snowman with coal eyes that follow the pointer, a carrot nose and stick arms; three balls tall, it gets a scarf.
- Too tall, too top-heavy or too big, and it topples into a heap. Throw a ball too hard and it bursts.

## The Claude Code mod

### Install

```text
/plugin marketplace add GiuseppeBellamacina/cosmic-plugins
/plugin install cosmic-seasons@cosmic-plugins
```

Where `/plugin` is not available, use a terminal:

```bash
claude plugin marketplace add GiuseppeBellamacina/cosmic-plugins
claude plugin install cosmic-seasons@cosmic-plugins
```

Then start a new session in the **Code** tab of the Claude desktop app. The snow falls behind the conversation and piles up on the prompt box and along the bottom of the window. The terminal and the editor extensions draw no backdrop, so there the mod does nothing. On mobile, with Reduce Motion on, or where the GPU cannot play the shader, a still snowy picture shows instead.

### Closing it

Click the **×** in the top right corner of the window: the snow is gone for the rest of the session and comes back in the next one. To turn it off for good, switch off **Snow on** in the settings.

### Settings

The gear next to the plugin in `/plugin` (or the rows under the plugin in `/config`) holds the settings. A change applies at once.

| Setting | Default | What it does |
| --- | --- | --- |
| Snow on | on | The master switch: off, no snow on any day. |
| First day | `12-01` | The first day of snow, as month-day: `12-01` is 1 December. |
| Last day | `01-07` | The last day of snow, as month-day. Earlier than the first day means across the new year. |
| Snowballs and snowmen | on | Dig, scoop snowballs and stack snowmen. Off, the snow only falls and piles up. |
| Pointer wind | on | The blizzard follows the pointer and the flakes swirl around it. |
| Snow piles up | on | Snow settles on the prompt box and along the bottom. Off, it only falls (and there is none to scoop). |

The days are your computer's local days. A date that is not month-day (such as `Dec 1`) falls back to the default.

## The web library

The snow falls over a wrapper element and piles on one element inside it (`box`), such as a card of your portfolio. Visitors can dig it, roll snowballs and stack snowmen. It follows the page's light or dark background, or takes `theme="light"` or `theme="dark"`. It needs no build step and has no dependencies.

**Any site, one script tag:**

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/GiuseppeBellamacina/cosmic-seasons@main/web/element.js"></script>

<cosmic-snow box=".card">
  <article class="card">...</article>
</cosmic-snow>
```

**React / Next.js:** `npm i github:GiuseppeBellamacina/cosmic-seasons`

```jsx
'use client' // Next.js app router
import { Snow } from 'cosmic-seasons/react'

<Snow box=".card"><article className="card">...</article></Snow>
```

**Svelte / SvelteKit:** the same install

```svelte
<script>import { snow } from 'cosmic-seasons/svelte'</script>
<section use:snow={{ box: '.card' }}><article class="card">...</article></section>
```

**Plain JavaScript:** `import { attach } from 'cosmic-seasons'`, then `const stop = attach(wrapper, { box: '.card' })`; call `stop()` to remove it.

| Option | Default | What it does |
| --- | --- | --- |
| `box` | the element marked `data-snow-box`, else the wrapper's first child | A selector (or, in plain JavaScript, an element) inside the wrapper: the snow piles on it. |
| `theme` | follows the background | `light` or `dark`. |

Leave some room above the box for the snow to fall in, with padding on the wrapper. [`web/example.html`](web/example.html) shows a decorated card: serve the folder (for example `python -m http.server`) and open it.

To pin a version, put a tag or a commit in place of `main` in the script URL, or after a `#` in the npm install (`github:GiuseppeBellamacina/cosmic-seasons#<commit>`).

## Develop

- `hooks/winter.ts` is the mod's GPU shader and `hooks/register.tsx` sets the backdrop, reads the settings and closes it on the ×.
- `claude plugin validate .` checks the shader and prints its cost; `claude plugin test .` runs `tests/*.test.tsx`.
- `src/engine/` is a readable port of the snow engine of claude.ai; `web/` wraps it as a web component, a React component and a Svelte action.
- `node tests/*.cross.mjs` and `node tests/visual/compare.mjs` check the port against the original minified chunks. They need those chunks in a `neve/` folder, which is not in the repository; `compare.mjs` also needs `python -m http.server 8777` running.

## License

MIT
