// The Colindo band: one line above the prompt, the level (one click to change it) and the session's counters.
// It costs no token: it only reads the files hooks/config.js writes, and runs that script to change the level.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Band } from './types'

const LEVELS = ['off', 'low', 'medium', 'full', 'strict']
const band = atom({ plugin: 'colindo', key: 'band' } as const, { level: 'medium', agents: 0, saved: 0 })

async function colindoDir($: EngineInterface): Promise<string> {
  const windows = (await $.session.info()).platform === 'windows'
  const home = windows ? await $.env.get('USERPROFILE') : await $.env.get('HOME')
  return `${(await $.env.get('CLAUDE_CONFIG_DIR')) || `${home}/.claude`}/colindo`
}

const readOr = async ($: EngineInterface, file: string, absent: string) => ((await $.fs.exists(file)) ? $.fs.read(file) : absent)

// Same rules as `switchedOff` and `level` in hooks/config.js, which this module cannot import (no Node here).
async function switchedOff($: EngineInterface): Promise<boolean> {
  if (/^off$/i.test((await $.env.get('COLINDO')) ?? '')) return true
  for (let dir = await $.session.cwd(), last = ''; dir !== last; last = dir, dir = dir.replace(/[\\/][^\\/]*$/, ''))
    if (await $.fs.exists(`${dir}/.no-colindo`).catch(() => false)) return true
  return false
}

async function readLevel($: EngineInterface, dir: string): Promise<string> {
  if (await switchedOff($)) return 'off'
  const none = (await $.env.get('CLAUDE_CODE_REMOTE')) === 'true' ? 'full' : 'medium' // nothing chosen yet
  const text = await readOr($, `${dir}/config.json`, '{}')
  try {
    const { level } = JSON.parse(text)
    return LEVELS.includes(level) ? level : none
  } catch {
    return none // damaged settings: what the hooks apply too
  }
}

// Same count as `stats` in hooks/config.js.
async function readStats($: EngineInterface, dir: string) {
  const id = (await $.session.id()).replace(/[^\w-]/g, '_')
  const lines = (await readOr($, `${dir}/sessions/${id}.log`, '')).split('\n')
  return {
    agents: lines.filter(l => l === 'a').length,
    saved: lines.reduce((sum, l) => sum + (l.startsWith('s ') ? Number(l.slice(2)) || 0 : 0), 0),
  }
}

// Only a mod is told how much of the plan is used; night mode (hooks/night.js) needs it to keep the share the user wants.
async function keepLimits($: EngineInterface, dir: string) {
  const { rateLimits } = await $.session.usage()
  if (rateLimits.length) await $.fs.write(`${dir}/limits.json`, JSON.stringify({ at: Date.now(), limits: rateLimits }))
}

// Undefined when a file could not be read: the band keeps the last known state.
async function refresh($: EngineInterface): Promise<Band | undefined> {
  try {
    const dir = await colindoDir($)
    const now = { level: await readLevel($, dir), ...(await readStats($, dir)) }
    await keepLimits($, dir).catch(() => undefined)
    await update($, band, () => now)
    return now
  } catch {
    return undefined
  }
}

async function setLevel($: EngineInterface, level: string) {
  const ran = await $.process
    .run(['node', `${$.plugin.root}/hooks/config.js`, 'level', level])
    .catch(error => ({ exitCode: 1, stderr: String(error) }))
  if (ran.exitCode !== 0) return $.ui.toast(`Colindo level not changed. ${ran.stderr.trim()}`)
  const now = await refresh($)
  if (now && now.level !== level) $.ui.toast(`Level ${level} saved, but Colindo stays off here: COLINDO=off or a .no-colindo file`)
}

const short = (n: number) => (n < 1000 ? `${n}` : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await refresh($)
    return next(e)
  })

  // These move to another session id without a session.start.
  on('command.run', { command: ['clear', 'resume', 'branch'] }, async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // next(e) rejects when nothing answers beneath (the test harness).
    const below = await next(e).catch(() => undefined)
    const { level, agents, saved } = await read($, band)
    const off = level === 'off'

    const { Box, Button, Text } = $.ui.resolve(e)
    const counters = [`agents ${agents}`, `${short(saved)} saved`]
    // `COLINDO   off  low  medium  full` is 30 cells. Graphical surfaces pad their Buttons: about 3 cells each.
    let room = e.props.bodyColumns - (e.surface === 'terminal' ? 30 : 42)
    const shown = counters.filter(text => (room -= text.length + 3) >= 0)

    const line = (
      <Box flexDirection="row" flexWrap="nowrap" alignItems="center" overflow="hidden" gap={3}>
        <Text bold={!off} dimColor={off} wrap="truncate-end">COLINDO</Text>
        <Box flexDirection="row" flexWrap="nowrap" flexShrink={0} gap={2}>
          {LEVELS.map(name => (
            <Button key={`level-${name}`} plain label={name} onPress={() => setLevel($, name)}>
              {name === level ? <Text bold color={off ? undefined : 'suggestion'}>{name}</Text> : <Text dimColor>{name}</Text>}
            </Button>
          ))}
        </Box>
        {shown.map(text => <Text dimColor wrap="truncate-end">{text}</Text>)}
      </Box>
    )
    return below ? <Box flexDirection="column">{line}{below}</Box> : line
  })
}
