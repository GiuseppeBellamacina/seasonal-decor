import { expect, test } from 'claude-code/testing'

const PROPS = { scene: 'winter', plugin: 'cosmic-seasons', glass: false }
const BACKDROP = { plugin: 'cosmic-seasons', component: 'Backdrop', requestId: 'b', props: PROPS } as const

test('the winter scene plays the snow shader over a still scene', async $ => {
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BACKDROP, surface })
    expect((await ui.find({ type: 'Shader' }))?.type).toBe('Shader')
    expect((await ui.find({ type: 'Svg' }))?.type).toBe('Svg')
    await ui.unmount()
  }
})

test('another scene is left to whoever drew it', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({ ...BACKDROP, props: { ...PROPS, scene: 'lagoon' }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})
