// <Snow>: snow over its children, piling on one of them.
//
//   import { Snow } from 'seasonal-decor/react'
//   <Snow box=".card"><div className="card">...</div></Snow>
//
// Props: `box` (a selector inside, default [data-snow-box] or the first child),
// `theme` ('light' | 'dark', default follows the background), `as` (the
// wrapping tag, default 'div'); the rest go to the wrapper.
import { createElement, useEffect, useRef } from 'react';
import { attach } from '../src/engine/index.js';

export function Snow({ box, theme, as = 'div', children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const target = el.querySelector(box ?? '[data-snow-box]') ?? el.firstElementChild;
    return attach(el, { box: target, theme });
  }, [box, theme]);
  return createElement(as, { ...rest, ref }, children);
}
