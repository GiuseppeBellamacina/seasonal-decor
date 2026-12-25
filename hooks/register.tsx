import type { Register } from 'claude-code'

// The still winter scene: the page in the app's own tones, flakes, a drift along
// the foot. The shader plays over it on desktop; alone it shows on mobile, under
// Reduce Motion, and wherever the shader cannot play.
const WINTER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
<style>
.sky { fill: light-dark(#faf9f5, #262624) }
.flakes { fill: light-dark(#aac5e6, #ffffff); fill-opacity: light-dark(0.9, 0.55) }
.drift { fill: light-dark(#ffffff, #e9e9e8) }
.shade { fill: light-dark(#aac9f0, #8b8c8e); fill-opacity: light-dark(0.3, 0.12) }
</style>
<rect class="sky" width="1600" height="900"/>
<g class="flakes"><circle cx="0" cy="755" r="1.7"/><circle cx="337" cy="598" r="2.3"/><circle cx="527" cy="617" r="2.8"/><circle cx="869" cy="561" r="2.5"/><circle cx="1307" cy="198" r="1.9"/><circle cx="1133" cy="572" r="1.1"/><circle cx="1094" cy="384" r="3.2"/><circle cx="1292" cy="101" r="2.2"/><circle cx="1477" cy="565" r="2.5"/><circle cx="924" cy="748" r="3.2"/><circle cx="596" cy="275" r="3.0"/><circle cx="532" cy="125" r="1.7"/><circle cx="686" cy="242" r="3.2"/><circle cx="892" cy="598" r="3.1"/><circle cx="94" cy="224" r="2.3"/><circle cx="814" cy="346" r="1.5"/><circle cx="1454" cy="45" r="1.9"/><circle cx="551" cy="545" r="3.2"/><circle cx="824" cy="136" r="2.0"/><circle cx="454" cy="299" r="2.0"/><circle cx="532" cy="436" r="2.5"/><circle cx="373" cy="743" r="2.1"/><circle cx="1381" cy="521" r="2.5"/><circle cx="826" cy="414" r="2.7"/><circle cx="1503" cy="325" r="2.7"/><circle cx="402" cy="481" r="1.8"/><circle cx="529" cy="321" r="2.9"/><circle cx="1404" cy="91" r="3.0"/><circle cx="124" cy="334" r="1.4"/><circle cx="125" cy="817" r="1.5"/><circle cx="1012" cy="118" r="2.1"/><circle cx="949" cy="113" r="3.2"/><circle cx="1415" cy="730" r="3.1"/><circle cx="1452" cy="624" r="1.7"/><circle cx="17" cy="204" r="1.2"/><circle cx="3" cy="506" r="1.6"/><circle cx="1186" cy="401" r="2.7"/><circle cx="381" cy="723" r="1.6"/><circle cx="598" cy="733" r="1.3"/><circle cx="783" cy="2" r="3.2"/><circle cx="1019" cy="756" r="1.1"/><circle cx="1440" cy="154" r="3.3"/><circle cx="904" cy="557" r="1.6"/><circle cx="356" cy="171" r="2.4"/><circle cx="84" cy="631" r="2.7"/><circle cx="1143" cy="409" r="1.1"/><circle cx="176" cy="754" r="1.3"/><circle cx="1101" cy="732" r="1.1"/><circle cx="1413" cy="706" r="3.4"/><circle cx="1527" cy="627" r="2.0"/><circle cx="397" cy="597" r="3.1"/><circle cx="637" cy="192" r="2.0"/><circle cx="1419" cy="458" r="1.8"/><circle cx="994" cy="603" r="1.8"/><circle cx="1160" cy="347" r="1.5"/><circle cx="499" cy="808" r="3.4"/><circle cx="1012" cy="715" r="3.2"/><circle cx="319" cy="529" r="1.3"/><circle cx="796" cy="457" r="2.9"/><circle cx="1513" cy="395" r="1.4"/><circle cx="715" cy="136" r="2.6"/><circle cx="835" cy="460" r="2.2"/><circle cx="1211" cy="297" r="2.8"/><circle cx="42" cy="245" r="2.3"/><circle cx="324" cy="593" r="1.7"/><circle cx="377" cy="541" r="2.0"/><circle cx="120" cy="634" r="3.0"/><circle cx="1465" cy="746" r="2.6"/><circle cx="1534" cy="21" r="2.8"/><circle cx="962" cy="594" r="3.2"/></g>
<path class="drift" d="M0 900V868C120 852 260 860 400 856S700 842 860 852 1180 864 1320 854 1520 848 1600 860V900Z"/>
<path class="shade" d="M0 900V884C200 874 420 882 640 876S1100 872 1300 880 1520 878 1600 882V900Z"/>
</svg>`

// The still summer scene: sky in the page's tone, a beach on the left sloping
// to the sea on the right, a castle. Its middle is always sky: summer.ts reads
// the page colour there.
const SUMMER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
<style>
.sky { fill: light-dark(#faf9f5, #262624) }
.sea { fill: light-dark(#7fbfd0, #1c4a5a) }
.sand { fill: light-dark(#ead9b5, #96805c) }
.foam { fill: none; stroke: light-dark(#ffffff, #d6e6ec); stroke-width: 4; stroke-linecap: round }
.door { fill: light-dark(#786242, #403424) }
.flag { fill: #d97757 }
.pole { fill: light-dark(#6b5c45, #4d402e) }
</style>
<rect class="sky" width="1600" height="900"/>
<path class="sea" d="M760 742Q900 736 1040 742T1320 742T1600 742V900H760Z"/>
<path class="sand" d="M0 900V632C300 640 560 680 800 742L1600 980V900Z"/>
<path class="foam" d="M770 744Q820 730 860 744M1180 742Q1230 722 1262 744"/>
<path class="sand" d="M180 660H420V626H180Z M196 626V560H244V626Z M356 626V560H404V626Z M262 626V520H338V626Z M262 520V508H276V520Z M293 520V508H307V520Z M324 520V508H338V520Z"/>
<path class="door" d="M288 660V638A12 12 0 0 1 312 638V660Z"/>
<rect class="pole" x="299" y="470" width="3" height="40"/>
<path class="flag" d="M299 472L278 478L299 484Z"/>
</svg>`

type Season = 'winter' | 'summer'
const SEASONS = {
  winter: { svg: WINTER, alt: 'Snow falling and piling up on a winter evening' },
  summer: { svg: SUMMER, alt: 'Waves breaking on a sandy beach with a sandcastle on a summer day' },
}

// April to September is summer, the rest winter (northern hemisphere).
export const seasonOf = (ms: number): Season => {
  const month = new Date(ms).getUTCMonth()
  return month >= 3 && month <= 8 ? 'summer' : 'winter'
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const chosen = options.season
    const season = chosen === 'winter' || chosen === 'summer' ? chosen : seasonOf(await $.clock.now())
    await $.theme.set({ backdrop: { scene: season } })
    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    const scene = e.props.scene
    if ((scene !== 'winter' && scene !== 'summer') || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    const { Shader, Svg } = $.ui.resolve(e)
    const still = <Svg source={SEASONS[scene].svg} alt={SEASONS[scene].alt} isInteractive />
    // the module path has to be a literal in the element itself
    return scene === 'winter' ? <Shader module="./winter.ts">{still}</Shader> : <Shader module="./summer.ts">{still}</Shader>
  })
}
