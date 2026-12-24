import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const DIR = '/home/u/.claude/colindo'
const CONFIG = `${DIR}/config.json`
const LOG = `${DIR}/sessions/s_1.log` // session id "s.1"
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const band = (bodyColumns = 100) => ({
  plugin: 'colindo',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns, scroll: { offset: 0, bodyRows: 12 }, view: {} },
}) as const

// On Windows the kit turns /home/u into C:\\home\\u before the hooks see it.
const unix = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

// The machine beneath the plugin: files in memory, and `node hooks/config.js level X` as the real script behaves.
function machine(on: On, files: Record<string, string>, env: Record<string, string> = { HOME: '/home/u' }, platform = 'linux') {
  const m = { files, runs: [] as string[][], broken: false, session: 's.1', exitCode: 0, toasts: [] as string[], asked: [] as string[] }
  mock.env(on, env)
  on('session.info', () => ({ value: { platform } }) as never)
  on('session.id', () => ({ value: m.session }))
  on('session.cwd', () => ({ value: '/work/shop/src' }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.toast', ($, e) => { m.toasts.push(JSON.stringify(e)); return { value: undefined } as never })
  on('fs.exists', ($, e) => { if (m.broken) throw new Error('EACCES'); m.asked.push(e.path); return { value: unix(e.path) in files } })
  on('fs.read', ($, e) => ({ value: files[unix(e.path)] }) as never)
  on('process.run', ($, e) => {
    m.runs.push([...e.argv])
    if (m.exitCode === 0) files[CONFIG] = JSON.stringify({ ...JSON.parse(files[CONFIG] ?? '{}'), level: e.argv[3] })
    return { value: { exitCode: m.exitCode, stdout: '', stderr: m.exitCode ? 'Colindo: broken' : '' } } as never
  })
  return m
}
const start = ($: any) => $.session.start({ cwd: '/work/shop/src', surface: 'terminal', isInteractive: true })
const endTurn = ($: any) => $.turn.complete({ answer: '', durationMs: 1 })
const texts = async (ui: any): Promise<string[]> => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
// The active level is the one bold name among the four.
const active = async (ui: any) => {
  const bold = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.bold && t.text !== 'COLINDO')
  return bold.map((t: any) => t.text).join()
}

test('no file: level full and counters at 0, on every surface', async ($, on) => {
  machine(on, {})
  await start($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...band(), surface })
    expect(await active(ui)).toBe('full')
    expect(await texts(ui)).toContain('agents 0')
    expect(await texts(ui)).toContain('0 saved')
    await ui.unmount()
  }
})

test('unknown level or damaged settings: full, as the hooks do', async ($, on) => {
  const m = machine(on, { [CONFIG]: '{"level":"nonsense"}' })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await active(ui)).toBe('full')
  m.files[CONFIG] = '{"level":"low"}'
  await endTurn($)
  expect(await active(ui)).toBe('low')
  m.files[CONFIG] = '{broken'
  await endTurn($)
  expect(await active(ui)).toBe('full')
})

test('a click runs config.js with the level and the band follows', async ($, on) => {
  const m = machine(on, { [CONFIG]: '{"level":"full","language":"French"}' })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  await ui.press({ key: 'level-low' })
  expect(m.runs.length).toBe(1)
  expect(m.runs[0]?.[0]).toBe('node')
  expect(m.runs[0]?.[1]).toMatch(/\/hooks\/config\.js$/)
  expect(m.runs[0]?.slice(2)).toEqual(['level', 'low'])
  expect(await active(ui)).toBe('low')

  m.exitCode = 1
  await ui.press({ key: 'level-off' })
  expect(await active(ui)).toBe('low')
  expect(m.toasts.join()).toContain('not changed')
})

test('counters: "a" lines counted, "s N" lines added up, again after an agent and at the end of a turn', async ($, on) => {
  const m = machine(on, { [LOG]: 'a\ns 1200\na\nl low\ns 82800\ns oops\n' })
  on('tool.call', () => { m.files[LOG] += 'a\n'; return { result: {} } as never })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await texts(ui)).toContain('agents 2')
  expect(await texts(ui)).toContain('84k saved')

  await $.tool.call({ tool: 'Agent', description: 'd', prompt: 'p' } as never)
  expect(await texts(ui)).toContain('agents 3')

  m.files[LOG] += 's 1200000\n'
  await endTurn($)
  expect(await texts(ui)).toContain('1.3M saved')
})

test('a read error keeps the last known state', async ($, on) => {
  const m = machine(on, { [CONFIG]: '{"level":"medium"}', [LOG]: 'a\n' })
  await start($)
  m.broken = true
  await endTurn($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await active(ui)).toBe('medium')
  expect(await texts(ui)).toContain('agents 1')
})

test('plan usage is written for night mode, only when there is a reading', async ($, on) => {
  const m = machine(on, {})
  let rateLimits: { kind: string; percentUsed: number }[] = []
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits } }) as never)
  on('fs.write', ($, e) => { m.files[unix(e.path)] = String(e.text); return { value: {} } as never })
  await start($)
  expect(`${DIR}/limits.json` in m.files).toBe(false)
  rateLimits = [{ kind: 'seven_day', percentUsed: 41 }]
  await endTurn($)
  expect(JSON.parse(m.files[`${DIR}/limits.json`] ?? '{}').limits).toEqual(rateLimits)
})

test('COLINDO=off: off, and a click says why it stays off', async ($, on) => {
  const m = machine(on, {}, { HOME: '/home/u', COLINDO: 'off' })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await active(ui)).toBe('off')
  await ui.press({ key: 'level-low' })
  expect(await active(ui)).toBe('off')
  expect(m.toasts.join()).toContain('stays off here')
})

test('.no-colindo in a parent folder: off', async ($, on) => {
  machine(on, { '/work/.no-colindo': '' })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await active(ui)).toBe('off')
})

test('CLAUDE_CONFIG_DIR wins', async ($, on) => {
  machine(on, { '/cfg/colindo/config.json': '{"level":"low"}' }, { HOME: '/home/u', CLAUDE_CONFIG_DIR: '/cfg' })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await active(ui)).toBe('low')
})

test('Windows uses USERPROFILE', async ($, on) => {
  const m = machine(on, {}, { HOME: '/c/Users/u', USERPROFILE: 'C:\\Users\\u' }, 'windows')
  await start($)
  // The kit runs on this machine's own path rules, so the end of the path is what can be checked.
  expect(m.asked.some(p => /C:.Users.u.\.claude.colindo.config\.json$/.test(p))).toBe(true)
})

test('short of room: "saved" goes first, then "agents", never the levels', async ($, on) => {
  machine(on, { [LOG]: 'a\ns 84000\n' })
  await start($)
  const seen = async (columns: number) => {
    const ui = await $.ui.mount({ ...band(columns), surface: 'terminal' })
    const all = await texts(ui)
    await ui.unmount()
    expect(all).toContain('medium')
    return [all.includes('agents 1'), all.includes('84k saved')]
  }
  // 30 cells, then 3 + "agents 1", then 3 + "84k saved".
  expect(await seen(53)).toEqual([true, true])
  expect(await seen(52)).toEqual([true, false])
  expect(await seen(41)).toEqual([true, false])
  expect(await seen(40)).toEqual([false, false])
})

test('another band stays drawn under this one', async ($, on) => {
  machine(on, {})
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>other band</Text>
  })
  await start($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  const all = await texts(ui)
  expect(all).toContain('other band')
  expect(all.indexOf('COLINDO')).toBeLessThan(all.indexOf('other band'))
})
