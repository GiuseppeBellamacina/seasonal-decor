# cosmic-seasons

Seasonal scenes behind your Claude Code conversation in the Claude desktop app.

Winter is the first one: snow falls, the mouse stirs it, and it piles up on the floor and on top of the prompt box.

- Move through the snow to dig it.
- Click on the snow to make it spray.
- Plough along the floor snow to start a snowball, then push it to make it grow.
- Press on a ball to drag it, and let go to throw it. A hard landing breaks it.
- Set a smaller ball on a bigger one to get a snowman with eyes that follow you.

## Install

```text
/plugin marketplace add GiuseppeBellamacina/cosmic-plugins
/plugin install cosmic-seasons@cosmic-plugins
```

## Where it shows

| Where | What you see |
| --- | --- |
| Desktop app, Code tab | The whole animated scene |
| Desktop app with reduced motion, mobile | A still winter sky |
| Terminal, editor extensions, Claude chat | Nothing: plugins can't draw there |

The plugin reads and sends no data. It replaces any theme another plugin set. Disable it to get the plain background back.

## On a web page

Early version, not published yet. Copy `web/winter.js`:

```html
<div data-snow>Snow settles on me</div>
<script src="winter.js"></script>
<script>
  const stop = CosmicSeasons.winter() // options: surfaces, zIndex, flakes
</script>
```

Try it by opening `web/index.html`. Check it with `node web/winter.check.mjs`.

## License

[MIT](LICENSE)
