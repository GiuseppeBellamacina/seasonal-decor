import type { Register } from 'claude-code'

// The sky under the shader: tinted in both modes so white snow stays visible.
// It is also all that shows where shaders don't play (mobile, reduced motion).
const SKY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" preserveAspectRatio="none">
<style>
.top { stop-color: light-dark(#b9cbe4, #111827) }
.low { stop-color: light-dark(#e3ebf5, #243049) }
</style>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="top"/><stop offset="1" class="low"/></linearGradient>
<rect width="16" height="9" fill="url(#sky)"/>
</svg>`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.theme.set({ backdrop: { scene: 'winter', glass: { blur: 4, opacity: 0.35 } } })
    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.props.scene !== 'winter' || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    if (e.surface === 'mobile') {
      const { Svg } = $.ui.resolve(e)
      return <Svg source={SKY} alt="A winter sky" />
    }
    const { Shader, Svg } = $.ui.resolve(e)
    return (
      <Shader module="./winter.ts">
        <Svg source={SKY} alt="Snow falling on a winter evening" isInteractive />
      </Shader>
    )
  })
}
