import type { Register } from 'claude-code'

// The still winter scene: the page in the app's own tones, flakes, a drift along
// the foot. The shader plays over it on desktop; alone it shows on mobile, under
// Reduce Motion, and wherever the shader cannot play; where it plays it covers
// this with the sky read from the middle, so keep that spot bare. The x top right
// closes it, at the same share of the window as in winter.ts.
const WINTER = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
<style>
.sky { fill: light-dark(#faf9f5, #262624) }
.flakes { fill: light-dark(#aac5e6, #ffffff); fill-opacity: light-dark(0.9, 0.55) }
.drift { fill: light-dark(#ffffff, #e9e9e8) }
.shade { fill: light-dark(#aac9f0, #8b8c8e); fill-opacity: light-dark(0.3, 0.12) }
.close circle { fill: light-dark(#403f3c, #ebebea); fill-opacity: 0.35 }
.close path { stroke: light-dark(#403f3c, #ebebea); stroke-width: 2; stroke-linecap: round }
</style>
<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
<rect class="sky" width="1600" height="900"/>
<g class="flakes"><circle cx="0" cy="755" r="1.7"/><circle cx="337" cy="598" r="2.3"/><circle cx="527" cy="617" r="2.8"/><circle cx="869" cy="561" r="2.5"/><circle cx="1307" cy="198" r="1.9"/><circle cx="1133" cy="572" r="1.1"/><circle cx="1094" cy="384" r="3.2"/><circle cx="1292" cy="101" r="2.2"/><circle cx="1477" cy="565" r="2.5"/><circle cx="924" cy="748" r="3.2"/><circle cx="596" cy="275" r="3.0"/><circle cx="532" cy="125" r="1.7"/><circle cx="686" cy="242" r="3.2"/><circle cx="892" cy="598" r="3.1"/><circle cx="94" cy="224" r="2.3"/><circle cx="814" cy="346" r="1.5"/><circle cx="1454" cy="45" r="1.9"/><circle cx="551" cy="545" r="3.2"/><circle cx="824" cy="136" r="2.0"/><circle cx="454" cy="299" r="2.0"/><circle cx="532" cy="436" r="2.5"/><circle cx="373" cy="743" r="2.1"/><circle cx="1381" cy="521" r="2.5"/><circle cx="826" cy="414" r="2.7"/><circle cx="1503" cy="325" r="2.7"/><circle cx="402" cy="481" r="1.8"/><circle cx="529" cy="321" r="2.9"/><circle cx="1404" cy="91" r="3.0"/><circle cx="124" cy="334" r="1.4"/><circle cx="125" cy="817" r="1.5"/><circle cx="1012" cy="118" r="2.1"/><circle cx="949" cy="113" r="3.2"/><circle cx="1415" cy="730" r="3.1"/><circle cx="1452" cy="624" r="1.7"/><circle cx="17" cy="204" r="1.2"/><circle cx="3" cy="506" r="1.6"/><circle cx="1186" cy="401" r="2.7"/><circle cx="381" cy="723" r="1.6"/><circle cx="598" cy="733" r="1.3"/><circle cx="783" cy="2" r="3.2"/><circle cx="1019" cy="756" r="1.1"/><circle cx="1440" cy="154" r="3.3"/><circle cx="904" cy="557" r="1.6"/><circle cx="356" cy="171" r="2.4"/><circle cx="84" cy="631" r="2.7"/><circle cx="1143" cy="409" r="1.1"/><circle cx="176" cy="754" r="1.3"/><circle cx="1101" cy="732" r="1.1"/><circle cx="1413" cy="706" r="3.4"/><circle cx="1527" cy="627" r="2.0"/><circle cx="397" cy="597" r="3.1"/><circle cx="637" cy="192" r="2.0"/><circle cx="1419" cy="458" r="1.8"/><circle cx="994" cy="603" r="1.8"/><circle cx="1160" cy="347" r="1.5"/><circle cx="499" cy="808" r="3.4"/><circle cx="1012" cy="715" r="3.2"/><circle cx="319" cy="529" r="1.3"/><circle cx="1513" cy="395" r="1.4"/><circle cx="715" cy="136" r="2.6"/><circle cx="835" cy="460" r="2.2"/><circle cx="1211" cy="297" r="2.8"/><circle cx="42" cy="245" r="2.3"/><circle cx="324" cy="593" r="1.7"/><circle cx="377" cy="541" r="2.0"/><circle cx="120" cy="634" r="3.0"/><circle cx="1465" cy="746" r="2.6"/><circle cx="1534" cy="21" r="2.8"/><circle cx="962" cy="594" r="3.2"/></g>
<path class="drift" d="M0 900V868C120 852 260 860 400 856S700 842 860 852 1180 864 1320 854 1520 848 1600 860V900Z"/>
<path class="shade" d="M0 900V884C200 874 420 882 640 876S1100 872 1300 880 1520 878 1600 882V900Z"/>
</svg>
<svg class="close" x="96.5%" y="8%" overflow="visible"><circle r="12"/><path d="M-6 -6L6 6M6 -6L-6 6"/></svg>
</svg>`

// The close button, where winter.ts draws it: of the width and height, from the top left.
const CLOSE = { x: 0.965, y: 0.08 }

// A month-day setting such as 12-01 as one number (1201), or the fallback when it is not a date.
const monthDay = (text: unknown, fallback: number) => {
  const [month, day] = String(text ?? '').trim().split('-').map(Number)
  const ok = /^\d{1,2}-\d{1,2}$/.test(String(text ?? '').trim()) && month! >= 1 && month! <= 12 && day! >= 1 && day! <= 31
  return ok ? month! * 100 + day! : fallback
}

// Is the local day of `ms` between `from` and `to` (MM-DD), both included? 12-01 to 01-07 wraps the new year.
export const inSeason = (ms: number, from: unknown, to: unknown) => {
  const d = new Date(ms)
  const day = (d.getMonth() + 1) * 100 + d.getDate()
  const a = monthDay(from, 1201)
  const b = monthDay(to, 107)
  return a <= b ? day >= a && day <= b : day >= a || day <= b
}

export const register: Register = (on, options) => {
  // a switch left unset is on
  const flag = (key: string) => options[key] !== false && options[key] !== 'false'

  on('session.start', async ($, e, next) => {
    if (flag('enabled') && inSeason(await $.clock.now(), options.from, options.to)) {
      // panels barely frosted: the default glass blurs away the snow piled behind the prompt box's top edge
      await $.theme.set({ backdrop: { scene: 'winter', glass: { blur: 0, opacity: 0.2 } } })
    }
    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.props.scene !== 'winter' || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    const { Shader, Svg } = $.ui.resolve(e)
    const values = { play: flag('play') ? 1 : 0, wind: flag('wind') ? 1 : 0, pile: flag('pile') ? 1 : 0 }
    return (
      <Shader module="./winter.ts" values={values}>
        <Svg source={WINTER} alt="Snow falling and piling up on a winter evening" isInteractive />
      </Shader>
    )
  })

  // the x closes the snow for this session
  on('ui.pointer', async ($, e, next) => {
    if (e.scene === 'winter' && Math.abs(e.x - CLOSE.x) < 0.04 && Math.abs(e.y - CLOSE.y) < 0.05) await $.theme.clear()
    return next(e)
  })
}
