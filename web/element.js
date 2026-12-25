// <cosmic-snow>: a season over whatever it wraps: snow piling on one element
// inside, or a sea and a beach with sand piling on it.
//
//   <script type="module" src=".../web/element.js"></script>
//   <cosmic-snow box=".card">
//     <div class="card">...</div>
//   </cosmic-snow>
//
// `box` is a selector inside it (default: the first element marked
// data-snow-box, else its first child). `theme` is light or dark (default:
// follows the background). `season` is auto (by the date), winter or summer.
import { attach } from '../src/index.js';

export class CosmicSnow extends HTMLElement {
  static observedAttributes = ['box', 'theme', 'season'];

  connectedCallback() {
    if (!this.style.display) this.style.display = 'block';
    this.start();
  }

  disconnectedCallback() {
    this.stop?.();
    this.stop = undefined;
  }

  attributeChangedCallback() {
    if (!this.stop) return;
    this.disconnectedCallback();
    this.start();
  }

  start() {
    const box =
      this.querySelector(this.getAttribute('box') ?? '[data-snow-box]') ?? this.firstElementChild;
    this.stop = attach(this, {
      box,
      theme: this.getAttribute('theme') ?? undefined,
      season: this.getAttribute('season') ?? undefined,
    });
  }
}

if (globalThis.customElements && !customElements.get('cosmic-snow')) {
  customElements.define('cosmic-snow', CosmicSnow);
}
