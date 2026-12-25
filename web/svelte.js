// use:snow: a season over an element: snow, or a sea and a beach, piling on one element inside it.
//
//   <script>import { snow } from 'cosmic-seasons/svelte'</script>
//   <section use:snow={{ box: '.card' }}><div class="card">...</div></section>
//
// Options: `box` (a selector inside, default [data-snow-box] or the first
// child), `theme` ('light' | 'dark', default follows the background),
// `season` ('auto' | 'winter' | 'summer', default auto: by the date).
import { attach } from '../src/index.js';

export function snow(node, options = {}) {
  const start = ({ box, theme, season } = {}) =>
    attach(node, {
      box: node.querySelector(box ?? '[data-snow-box]') ?? node.firstElementChild,
      theme,
      season,
    });
  let stop = start(options);
  return {
    update(next) {
      stop();
      stop = start(next);
    },
    destroy() {
      stop();
    },
  };
}
