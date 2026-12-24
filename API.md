# PF2e Plus API v1

Read the module entry after Foundry ready. Both API versions are integers. Treat missing or unsupported capabilities as unavailable. An incompatible system leaves the API unset. No network endpoint, writable global event ledger or persistent Plus flags exist.

```js
const mod = game.modules.get('kars-pf2e-plus')
const events = mod?.active && mod.api?.version === 1 && mod.api.events
if (events?.version === 1) {
  const stop = events.subscribe(event => console.log(event.kind, event.state))
  // Disconnect when the consumer closes.
  stop()
}
```

## Chat Archiver

- `events.get(messageId)` returns one frozen local record or null. `events.snapshot()` returns one such record for each currently visible Chat document in collection order. Get a fresh snapshot after access changes or reconnect. Discard old snapshots and do not persist records across users.
- `events.subscribe(callback, {replay:false})` watches new semantic transitions. With replay true the callback first receives the current snapshot. Return value is an unsubscribe function. Listener failures are isolated. The API supplies current state and live changes, without reconstructing historical transitions during absences.
- `events.canArchive(messageId)` is a conservative eligibility check. **Archive All must call it for every message and check again immediately before committing.** Skip unavailable results, exceptions and false. Pending, in-progress, unknown, inaccessible, missing and disconnected messages stay live. Only a GM with native delete permission can get true. The consumer still owns confirmation, concurrent changes, preserving whisper and blind access, native permissions, storage and any actual archival. Plus never changes a Chat message in response to an event.
- Record fields are `{version:1, messageId, kind, state, key}`. The opaque key encodes world, message, kind and state. Compare it against the **last** state of that message, since a reopened decision may revisit an earlier state. Replicas see the same key for the same permitted projection. No actor, speaker, target, outcome, text, roll value, HP or flag payload is returned. Never send these records to other clients.
- Checks for message visibility, content visibility, blind author and whisper recipients precede any PF2e inspection. A loss of access produces no notification about a concealed record. Retire locally cached data on permission changes. Like native Foundry this runs on a trusted client and cannot isolate arbitrary JavaScript already running with the user's permissions.

| Native evidence | Kind | Default state |
|---|---|---|
| Defense spell context, casting data or spell origin | spell | pending |
| Attack context, damage roll, item action | attack, damage-roll, action | pending |
| Save or check with a native roll | save, check | resolved |
| Save or check without a roll | save, check | pending |
| Damage taken or applied damage | application | completed, then reverted on native reversal |
| Other or ambiguous Chat | chat | unknown |
| Observed deletion | previous kind | cancelled for open work, otherwise deleted. No tombstone replay |

A failed saving throw is a resolved roll. It does not signal a workflow failure. A spell, save, damage roll and each application have separate IDs. PF2e 8.7.2 provides no reliable universal completion marker linking all of these. Therefore a reusable spell card and damage roll remain live even after damage application or reversal. Plus never infers completion from time, nearby rolls, rendered HTML, unchanged HP or a target list.

### Decision sources

A trusted integration may call `events.registerDecisionSource(read)` on each client. The synchronous reader gets a visible local ChatMessage and returns null if unrelated, otherwise one state string or a nonempty array of states covering all decisions it owns on that card. Use an authoritative durable document field, and issue the same result on replay. No source is bundled and no fields are added to native documents. Register before using archive eligibility. The returned function unregisters the reader. Both operations silently re-index.

States in descending precedence are `unknown`, `pending`, `in-progress`, `failed`, `cancelled`, `reverted`, `resolved`, and `completed`. Any non-null reader result takes responsibility for the card's native default. Report pending for each open choice, including retryable attempts. Report failed only for closed failures. Malformed or throwing readers produce unknown. Sources must be pure, synchronous, permission-aware and non-recursive. Changes are observed via native Chat updates. Changes outside Chat require a fresh query. Use a consistent producer set across sessions. The API cannot coordinate third-party consumers that ignore these constraints.

## Music Director

`events.onCue(callback)` subscribes to the single frozen cue `{version:1,type:'roll'}` and returns an unsubscribe function. Only the current active GM receives fresh public check, save, attack or damage roll cues. No blind, whisper or secret-option cue. No snapshots, undo, HP, combat ratings, identities, location, hints, frames, downloads, playback or synchronization. A missing active GM is silent. Do not use the Chat API as a player broadcast channel.

## Authority and delivery

One listener per native create, update and delete Chat hook. The local message collection supplies authoritative documents. Repeated hooks for the same state and stale document references are discarded. Ready and socket reconnect rebuild current state silently from the local collection. No polling, custom socket emissions, frame hooks or document writes. A full reload rehydrates whatever Foundry restores. Transitions missed while offline are not replayed as fresh cues. This is local idempotence, without a distributed transaction guarantee across simultaneous GM changes. No GM is needed to inspect one's own permitted records.

## 3D consumer

See [adapter v1](ADAPTER.md). In setup Plus offers the optional provider to Support's version 1 registration method. Legacy Support without that method keeps its own behavior. No hard module dependency in either direction. Adapter input and native document return values are for local UI code with its own authorization checks. They are never event payloads.
