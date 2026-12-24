# Fear actions

In **Configure Controls**, assign a key to **Fear actions**. Select an owned creature, target the intended creature and open that menu. Alternatively, use a script macro.

```js
await game.modules.get('kars-pf2e-plus').api.fear.menu()
```

The action menu uses PF2e statistics and actual placed tokens on the current scene. The active GM must be connected to validate private comparisons and perform authorized writes. Ordinary actions require no GM approval. Keep that GM browser profile and its storage available.

## Playing a turn

- The initiating controller chooses a language or approach where relevant and confirms circumstances the table needs to judge. For a public roll, their own statistic, roll and modifiers appear on the native card. For a private roll, use the local controls above the Chat input or reopen the menu.
- The responding creature’s controller handles a Fortitude save. An active GM only takes that role if no eligible player is available. The initiator sees the outcome and activates it. Death requires an additional explicit confirmation. No forced movement, action debit or automatic resource spending occurs.
- Use native reroll on a public check where permitted, then accept the replacement. For a replaced save, withdraw prior grants with the original controller first. The save controller then accepts the replacement. A private draft does not create a shared rerollable message.
- Reopen the menu to resume after a reload. A submitted native roll must be reconciled before a retry. Retry only after verifying that the previous dialog is closed and no roll exists. Conflicting evidence or a changed item needs manual reconciliation. Never use a second attempt to repair an already applied effect.

## Rules used

**Scare to Death** uses legendary Intimidation against a living creature within 30 feet with mutual perception. A communication problem gives a single −4 circumstance penalty. Incapacitation is checked on the initial check and a required Fortitude save. Only a critically failed save carries the death outcome. Other save results give frightened 2 and fleeing for one round. Regular success gives frightened 2, failure gives frightened 1, and critical failure has no condition.

**Demoralize** uses auditory communication by default. Intimidating Glare uses sight. Intimidating Prowess requires actual physical menace and uses the native modifier. A critical success with Terrified Retreat adds fleeing only against a lower-level target.

**Disturbing Knowledge** uses one Occultism roll. Master proficiency permits one enemy and legendary proficiency permits multiple distinct enemies. Each Will DC is resolved independently. Multiple critical failures produce only one self-frightened grant.

Temporary immunity starts with a validated attempt, including a failure. Scare to Death lasts one minute and Disturbing Knowledge lasts 24 hours, independent of the source. Demoralize lasts ten minutes per acting creature. Time uses the world clock. Linked placements share actor immunity. Distinct synthetic actors do not. Rerolls and reversal of conditions leave the immunity clock alone. See the [Player Core temporary immunity rule](https://conjurvtt.com/codex/rules/2316) and [Paizo errata](https://paizo.com/pathfinder/faq/).

## Scope and privacy

The GM service performs the opposed comparison against contextual statistics. A native unopposed player roll supplies the dice. Shared cards omit opposing DCs, outcome notes and embedded secondary checks. Native Chat documents remain under Foundry permissions. This does not hide actor documents already distributed by Foundry. A private submission uses recipient-scoped dice evidence and does not create a shared Chat message. Like native Foundry, the system relies on connected clients for dice. It checks the user, role, permit, natural result, selected substitution, native modifier and total.

The public workflow covers the listed actions initiated through Plus. It does not capture unrelated PF2e rolls. Use native adjudication for special cases beyond the supported action variants. The separate private ledger lives in the active GM's browser. Losing the profile blocks further private changes. Keep a dedicated profile and back up before testing. No automatic cross-GM migration or retroactive conversion of legacy data occurs.

## API v1

`api.fear.list()` returns the current user's safe controls. `api.fear.command(entry,command,options)` submits one permitted command and rechecks its revision. Submission is not confirmation. Use the current entry after the service responds. `api.fear.sync()` requests a refresh. The menu handles the confirmations and is the preferred entry point. Neither polling nor rendering prompts rolls dice.
