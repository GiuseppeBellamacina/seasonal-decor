// <seasonal-snow>: snow over whatever it wraps, piling on one element inside.
//
//   <script type="module" src=".../web/element.js"></script>
//   <seasonal-snow box=".card">
//     <div class="card">...</div>
//   </seasonal-snow>
//
// `box` is a selector inside it (default: the first element marked
// data-snow-box, else its first child). `theme` is light or dark (default:
// follows the background).
import { attach } from '../src/engine/index.js';

export class SeasonalSnow extends HTMLElement {
  static observedAttributes = ['box', 'theme'];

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
    this.stop = attach(this, { box, theme: this.getAttribute('theme') ?? undefined });
  }
}

if (globalThis.customElements && !customElements.get('seasonal-snow')) {
  customElements.define('seasonal-snow', SeasonalSnow);
}
