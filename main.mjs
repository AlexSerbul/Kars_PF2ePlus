import {adapter} from './adapter.mjs'
import {createEvents} from './events.mjs'

const id = 'kars-pf2e-plus'
Hooks.once('init', () => {
  const mod = game.modules.get(id)
  if (!mod?.active || mod.api?.version === 1) return
  if (!adapter.supported()) {
    console.warn('Kars PF2e Plus | Requires Foundry 14 and PF2e 8 or newer')
    return
  }
  const manager = createEvents(game)
  mod.api = Object.freeze({version: 1, adapter, events: manager.api})
  Hooks.once('setup', () => {
    const support = game.modules.get('kars-3d-support')
    if (support?.active && support.api?.version === 1) support.api.registerRules?.(adapter)
  })
  Hooks.once('ready', () => {
    manager.sync()
    for (const op of ['create', 'update', 'delete']) {
      Hooks.on(op + 'ChatMessage', doc => manager.observe(doc, op))
    }
    Hooks.on('updateUser', user => { if (user.id === game.user.id) manager.sync() })
    game.socket?.io?.on('reconnect', manager.sync)
  })
})
