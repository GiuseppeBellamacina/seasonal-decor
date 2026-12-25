import { expect, test } from 'claude-code/testing'
import { seasonOf } from '../hooks/register'

const BACKDROP = { plugin: 'cosmic-seasons', component: 'Backdrop', requestId: 'b' } as const
const props = (scene: string) => ({ scene, plugin: 'cosmic-seasons', glass: false as const })

test('each season plays its shader over a still scene', async $ => {
  for (const scene of ['winter', 'summer']) {
    for (const surface of ['desktop', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...BACKDROP, props: props(scene), surface })
      expect((await ui.find({ type: 'Shader' }))?.type).toBe('Shader')
      expect((await ui.find({ type: 'Svg' }))?.type).toBe('Svg')
      await ui.unmount()
    }
  }
})

test('another scene is left to whoever drew it', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({ ...BACKDROP, props: props('lagoon'), surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('auto picks summer from April to September, winter otherwise', () => {
  expect(seasonOf(Date.parse('2026-07-15T12:00:00Z'))).toBe('summer')
  expect(seasonOf(Date.parse('2026-04-01T12:00:00Z'))).toBe('summer')
  expect(seasonOf(Date.parse('2026-09-30T12:00:00Z'))).toBe('summer')
  expect(seasonOf(Date.parse('2026-12-25T12:00:00Z'))).toBe('winter')
  expect(seasonOf(Date.parse('2026-03-31T12:00:00Z'))).toBe('winter')
})
