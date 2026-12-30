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

### Optional encounter cues in Plus 0.1.11

After ready, check `events.version === 1` and `events.music?.version === 1`. Call `const off = events.music.subscribe(fn)` once per consumer and call `off()` at teardown. Keep the existing roll subscription separate. Consumers need no Foundry combat hooks.

The connected active GM alone receives frozen `{version:1,type:'combat-start'}` and `{version:1,type:'combat-end'}` locally. Start requires a committed change from an unstarted encounter to a positive round. A round reset to zero or deletion while running ends it. Creation, loading, reconnect, subscription, round advancement and sidebar switches emit nothing. An already running public encounter can later emit an end without a corresponding start. Treat cues as advisory and allow missing ends.

Eligibility requires an active encounter on the active table scene with at least one participant. All rows, groups and current token placements must be public, including PF2e troop members. Hidden, secret, ghosted, mixed, missing and off-scene placements suppress the entire transition. A scene-less encounter can qualify when all placements are on that scene. This checks native public metadata and the Kars ghost flag. It cannot establish each player's line of sight or account for custom secrecy policies. No combat identity, participants, outcome, replay, persistence or network messages are supplied.

### Optional private roll signal in Plus 0.1.11

Use a separate GM-local callback with `const off = events.music.onPrivateRoll(fn)` when available. A fresh native Chat roll with `blind === true` produces a frozen `{version:1,type:'blind-roll'}` only for the connected active GM with access to the message and its content. This includes blind checks with the secret option, blind GM whispers and native blind dice rolls without a PF2e context. A nonblind secret roll, ordinary whisper, historical entry or edit cannot trigger this signal. Call `off()` at teardown.

Keep this callback local to the GM. A consumer may use the signal to shape a later public cue. Never forward its arrival or timing to players or use it to trigger a public write.

### Optional current difficulty in Plus 0.1.12

Use `events.music.version === 1` and check both methods. Plus 0.1.11 supports encounter transitions and private rolls without these methods.

```js
const music = events?.music
if (music?.version === 1 && typeof music.difficulty === 'function' &&
    typeof music.onDifficulty === 'function') {
  const unsubscribe = music.onDifficulty(applyLocalDifficulty)
  applyLocalDifficulty(music.difficulty())
  // Re-read on re-arming or reconnect. Call unsubscribe() on teardown.
}
```

Only the connected active GM can receive a frozen `{version:1,type:'combat',tier}`. The tier is `trivial`, `low`, `moderate`, `severe`, `extreme` or `unknown`. The last value means a public fight is underway but a reliable rating is unavailable, including when a side has no remaining participants. It conveys no outcome.

A null result means there is no safe current snapshot. Clear the automatic difficulty contribution. Never infer victory, defeat or a new track from null. A suspended or private fight may still be underway. An absent API means the caller can continue using the existing event streams.

The active table scene controls selection, independent of the GM's viewed scene. Every combatant, placement, group and troop member must pass the same visibility checks as encounter cues. Even one hidden or ghosted row blocks the whole rating. No identity, budget, XP, HP, turn or cause is sent. Keep the rating local to the GM. Do not put it into public playback state.

Plus uses PF2e's own GM XP calculator on the remaining roster. It counts each actor once, excludes defeated and dead actors, uses participating party characters other than minions and eidolons, and passes opposition character and NPC levels, simple or complex hazards and the current Proficiency Without Level setting. The system's static encounter budget can differ because it includes defeated actors and can fall back to party members outside the encounter. This is a difficulty estimate only. It does not classify victory or estimate injury severity.

`onDifficulty(fn)` returns an unsubscribe function. It does not replay on registration. Changes are coalesced in a microtask and compared by value, including a return to null. Startup and reconnect do not replay combat starts. Read on demand on Start, including mid-fight. The consumer needs no combat hooks or polling.

### Optional scene and public event callbacks in Plus 0.1.14

Feature-detect each method. Only the connected active GM receives positive signals. Subscribe once, sample on Start and unsubscribe at teardown.

```js
const offScene = music.onScene?.(setLocalLocation)
setLocalLocation(music.scene?.() ?? null)
const offEvent = music.onEvent?.(accent)
```

- `scene()` returns null or a frozen `{version:1,type:'scene',label}`. The label is the explicit trimmed navigation label on the active table scene. Missing, blank, overlong or unsafe labels return null. The viewed scene and the underlying scene name are never substitutes. Foundry 14 shows the active navigation label to players even if the inactive scene would be restricted. Treat labels as plain text.
- `onScene(fn)` emits changes in that value, including null when access or context is lost. Equal labels do not distinguish locations. Keep the local mapping and label on the GM seat.
- `onEvent(fn)` emits a frozen `{version:1,type}` only on new evidence. A `round` requires a single forward step in an already running public encounter. A `defeat` requires a visible tracker row changing from undefeated to defeated. A `spell` requires a fresh public PF2e cast card with the native cast option, current user, owned speaker and matching spell and spellcasting entry. Informational Send, embedded item spells, secret casts, edits and history are excluded. Cards outside the 30-second freshness window are skipped. No action, spell, token, user, count or round number is included.

Ambiguous, hidden or mixed active encounters suppress these events. They provide local musical cues only. Do not treat them as gameplay authority. Both subscriptions return an unsubscribe function. Neither replays history. Older moment subscribers retain the original event vocabulary.

### Optional public moments in Plus 0.1.13

Feature-detect `events.music?.onMoment`. Call `const off = events.music.onMoment(fn)` and call `off()` when disarming. The callback receives a frozen `{version:1,type}` on the connected active GM only. Nothing replays on subscription or reconnect. No actor, target, roll, HP or message data is sent. Keep these signals local. For a public check, the existing generic roll callback runs first. Consumers should merge these accents.

| Type | Evidence |
|---|---|
| damage, healing | A public PF2e application receipt matches a recent post-update on the same actor and author. Each direction accumulates separately per creature in a combat round or the last 15 seconds outside combat. Reaching at least half maximum HP consumes that bucket. Only actual HP counts. |
| critical-success, critical-failure | A native evaluated public check shows the final degree to players. The degree in the roll, context and public result markup agrees. Rerolls are excluded. |
| recovery-check | A public native dying recovery flat check of any degree. This takes precedence over a critical on the same card. It makes no claim about survival or a condition change. |

Only unambiguous public placements on the active scene qualify. A hidden or mixed encounter suppresses moments. Blind checks retain their separate private callback. Historical cards, edits, raw damage rolls, manual HP edits alone, temp HP, stamina and shield damage cannot trigger a health accent. A reverted or deleted receipt drops out of a pending sum. A cue already delivered cannot be withdrawn.

This is best effort. The matching actor update must arrive before its receipt within five seconds. A later HP change supersedes an unmatched update. Unavailable speaker or source evidence, modified result markup and missing system metadata can suppress a cue. Each pending bucket retains up to 256 matching receipts in memory. The module relies on the current Foundry documents and originating user of the document hooks. These signals provide no authority for rules or document writes.

## Authority and delivery

One listener per native create, update and delete Chat hook. The local message collection supplies authoritative documents. Repeated hooks for the same state and stale document references are discarded. Ready and socket reconnect rebuild current state silently from the local collection. No polling, custom socket emissions, frame hooks or document writes. A full reload rehydrates whatever Foundry restores. Transitions missed while offline are not replayed as fresh cues. This is local idempotence, without a distributed transaction guarantee across simultaneous GM changes. No GM is needed to inspect one's own permitted records.

## 3D consumer

See [adapter v1](ADAPTER.md). In setup Plus offers the optional provider to Support's version 1 registration method. Legacy Support without that method keeps its own behavior. No hard module dependency in either direction. Adapter input and native document return values are for local UI code with its own authorization checks. They are never event payloads.

## On-demand cover · API v1, Plus 0.1.1 with Support 0.4.4

After ready, an explicit check or attack preview can request one direction using current Token placeables. A visible observer-relative HUD calls the same advisory logic. No roll hook, automatic modifier or extra player message is installed.

```js
const plus = game.modules.get('kars-pf2e-plus')
const observer = canvas.tokens.controlled[0]
const target = [...game.user.targets][0]
const advice = plus?.active && plus.api?.version === 1
  ? plus.api.cover?.(observer, target)
  : null
if (advice) console.log(advice.detail)
```

The call is synchronous. It returns null if Support is missing or incompatible, the 3D board is inactive, either placeable is stale or hidden, the observer lacks authorization, the tokens are identical or a required sight result is pending. Try again only on a subsequent user request. A null result does not mean clear sight. Chat events work independently.

| Field | Meaning |
|---|---|
| suggested | Geometric grade from the single best eye, before GM rulings |
| grade | Current grade after the directional GM ruling. Empty string means no cover. Blocked means below the sight threshold. |
| bonus | Nominal circumstance bonus for that grade. None 0, Lesser 1, Standard 2, Greater 4, Blocked null. Never add this value to native AC. |
| ruling | null for automatic grading, empty string for explicit GM choice of no cover, otherwise Lesser, Standard or Greater |
| nativeBonus | Recognized enabled PF2e cover modifier, limited to GM or target owner, otherwise null. Never a defense total. |
| sees, visible, total, effect | Sight threshold, exact sample counts and independent physical line of effect. A GM grade does not grant detection. |
| creature | At least one eligible creature individually obstructed half or more of the samples. No identities or silhouettes. |
| detail | Local HUD text, including any GM ruling and the native modifier when permitted |

Grading uses the visible fraction without rounding. Below 10% is Blocked. From 10% through 20% is Greater, above 20% through 60% is Standard and above 60% through 80% is Lesser. Above 80%, a qualifying intervening creature gives Lesser. Otherwise the target has no cover. Obstruction from multiple creatures is never pooled.

The result is a frozen local snapshot. Do not persist or broadcast it. Do not assume a previous answer remains valid on the next action. Support owns the only geometric cache, scoped to the local viewer, scene and ordered pair. It reuses sight records from the active observer when available. Only a demand can trigger a missing calculation. Camera motion does not change world geometry.

Support bounds the cache to 256 pairs. A move, size or elevation change, insertion or removal evicts endpoints and sightlines crossed by the previous, swept or new body. A real recipe edit, a door change or scene switch clears scene results. A revision increment with unchanged geometry preserves unrelated pairs. GM rulings and active native modifiers are read separately on each demand. See the local Support API's performance().cover counters for hits, calculations, sight reuse, sight calculations, candidate tests, invalidations, resets and entries.

## Detection and review

The existing v1 entry points remain available. Read [detection](DETECTION.md), [native check review](STEALTH.md) and [decision records](DECISIONS.md) for the additional versioned interfaces. The advisory extension requires Support 0.4.6 or later. The earlier on-demand cover contract remains unchanged. A live Sneak binding also holds its native Chat card until the GM closes the binding.
