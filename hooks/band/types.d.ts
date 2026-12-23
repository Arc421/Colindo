export type Band = { level: string; agents: number; saved: number }

declare module 'claude-code' {
  interface PluginState {
    colindo: { band: Band }
  }
}
