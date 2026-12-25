// <Snow>: a season over its children: snow, or a sea and a beach, piling on one of them.
//
//   import { Snow } from 'cosmic-seasons/react'
//   <Snow box=".card"><div className="card">...</div></Snow>
//
// Props: `box` (a selector inside, default [data-snow-box] or the first child),
// `theme` ('light' | 'dark', default follows the background), `season`
// ('auto' | 'winter' | 'summer', default auto: by the date), `as` (the
// wrapping tag, default 'div'); the rest go to the wrapper.
import { createElement, useEffect, useRef } from 'react';
import { attach } from '../src/index.js';

export function Snow({ box, theme, season, as = 'div', children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const target = el.querySelector(box ?? '[data-snow-box]') ?? el.firstElementChild;
    return attach(el, { box: target, theme, season });
  }, [box, theme, season]);
  return createElement(as, { ...rest, ref }, children);
}
