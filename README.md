# cosmic-seasons

Seasonal scenes behind your Claude Code conversation in the Claude desktop app.

**Winter** — snow falls behind the conversation and piles up on the prompt box and along the bottom of the window.

- Move the pointer through the snow to dig it; crumbs fly up.
- Fling the pointer through the air and the blizzard turns with it.
- Press on the snow to scoop a snowball, drag it along the snow to grow it, let go to throw it.
- Drop a ball gently onto a bigger one to stack it: a stack on a big enough base becomes a snowman with
  coal eyes that follow the pointer, a carrot nose and stick arms; three tall, it gets a scarf.
- Too tall, too top-heavy or too big, and it topples into a heap. Throw a ball too hard and it bursts.

**Summer** — a sea behind the conversation, a beach along the bottom and a dune on the prompt box.

- Waves wash up the beach, wet the sand and slowly smooth it back; now and then a big one comes in.
- Move the pointer over the sea to ripple it, press on it to splash; fling the pointer to raise the wind.
- Move the pointer through the sand to dig it. Press on the sand to fill a bucket, drag it through the
  sand to fill it more, let go to turn it out as a tower.
- Turn a tower out on top of a big one to stack it: the top becomes a castle with battlements and a flag
  that flies with the wind, windows below and a door at the foot.
- Too tall, too top-heavy or thrown too hard, and it crumbles. Big waves wear away towers on the shore.

## Season

The `season` option picks the scene: `auto` (the default) shows summer from April to September and
winter otherwise; `winter` or `summer` keeps one. Set it in `/plugin` → cosmic-seasons → configure, or in
settings under `pluginConfigs`.

## Install

```
/plugin marketplace add GiuseppeBellamacina/cosmic-plugins
/plugin install cosmic-seasons@cosmic-plugins
```

The scene plays in the desktop app (the Code tab). On mobile, with Reduce Motion, or where the GPU
shader cannot play, a still snowy scene shows instead. The terminal and editors draw no backdrop.

## On a web page

Both seasons also decorate any element of a site. In winter, snow falls over a wrapper and piles on
the element you name (`box`); visitors dig it, roll snowballs and stack snowmen. In summer, a sea
washes up a beach along the wrapper's foot and sand lies on the `box`; visitors fill buckets, turn out
towers and stack sandcastles. `season` is `auto` (the default: summer April to September, as in the
mod), `winter` or `summer`. It follows the page's light or dark background, or takes
`theme="light"` / `theme="dark"`. Under Reduce Motion the sea and the surf hold still.

**Any site, one script tag** (no build step):

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/GiuseppeBellamacina/cosmic-seasons@main/web/element.js"></script>

<cosmic-snow box=".card" season="summer">
  <article class="card">...</article>
</cosmic-snow>
```

**React / Next.js**: `npm i github:GiuseppeBellamacina/cosmic-seasons`

```jsx
'use client' // Next.js app router
import { Snow } from 'cosmic-seasons/react'

<Snow box=".card" season="summer"><article className="card">...</article></Snow>
```

**Svelte / SvelteKit**: same install

```svelte
<script>import { snow } from 'cosmic-seasons/svelte'</script>
<section use:snow={{ box: '.card', season: 'summer' }}><article class="card">...</article></section>
```

**Plain JavaScript**: `import { attach } from 'cosmic-seasons'`, then
`const stop = attach(wrapper, { box: '.card', season: 'auto' })`; call `stop()` to remove it.

Without `box`, the element marked `data-snow-box` is used, else the wrapper's first child.
`web/example.html` shows a winter card and a summer card.

## Develop

- `hooks/winter.ts` and `hooks/summer.ts` are the GPU shaders; `hooks/register.tsx` picks the season and sets the backdrop.
- `claude plugin validate .` checks the shader and prints its cost; `claude plugin test .` runs `tests/*.test.tsx`.
- `src/engine/` is the readable port of the claude.ai snow engine, `src/summer/` the summer scene on a 2D canvas, `src/index.js` the entry that picks the season; `web/` wraps it as a web component, a React component and a Svelte action.
- `node tests/visual/compare.mjs` (with `python -m http.server 8777` running and the original chunks in the git-ignored `neve/`) proves the port identical to the original.
