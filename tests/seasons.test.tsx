import { expect, test } from 'claude-code/testing'
import { inSeason } from '../hooks/register'

const BACKDROP = { plugin: 'cosmic-seasons', component: 'Backdrop', requestId: 'b' } as const
const props = (scene: string) => ({ scene, plugin: 'cosmic-seasons', glass: false as const })
const day = (month: number, date: number) => new Date(2026, month - 1, date, 12).getTime()

test('winter plays its shader over a still scene', async $ => {
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BACKDROP, props: props('winter'), surface })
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
  const ui = await $.ui.mount({ ...BACKDROP, props: props('lagoon'), surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('snow from 1 December to 7 January by default, across the new year', () => {
  expect(inSeason(day(12, 1), undefined, undefined)).toBe(true)
  expect(inSeason(day(12, 25), '12-01', '01-07')).toBe(true)
  expect(inSeason(day(1, 7), '12-01', '01-07')).toBe(true)
  expect(inSeason(day(1, 8), '12-01', '01-07')).toBe(false)
  expect(inSeason(day(11, 30), '12-01', '01-07')).toBe(false)
  expect(inSeason(day(7, 15), '12-01', '01-07')).toBe(false)
})

test('a window within one year, and a bad date falls back to the default', () => {
  expect(inSeason(day(2, 10), '02-01', '02-28')).toBe(true)
  expect(inSeason(day(3, 1), '02-01', '02-28')).toBe(false)
  expect(inSeason(day(12, 20), 'christmas', '1-7')).toBe(true)
  expect(inSeason(day(6, 20), '13-01', '01-40')).toBe(false)
})
