# Optional 3D rules adapter v1

Kars 3D Support exposes `api.registerRules(adapter)` during Foundry init. Plus offers its provider once during setup if the interface exists. Either load order works. Support accepts a single compatible provider. Without Support, Plus continues observing Chat. Without Plus, Support retains system-independent 3D.

The adapter operates on the caller's local Token placeables. Keep ownership, visibility, board and scene checks in the UI. Never forward the adapter's native documents or data through the event API or sockets. All methods except editHP are synchronous.

| Area | Plus provider | 3D Support |
|---|---|---|
| Tokens | supported, creature, character, unknown, condition, state | Visibility, colors, camera, drops, selection and sheet controls |
| Melee | reach, enemy, ally, canAttack, alliance, canFlank, flanking, attach | Geometry, line of effect, tolerance, GM ruling and token lifetime |
| Reactions | reactionLabel, reactive, unknown, enemy, creature, canAct, provokes | Budget checks, interrupt and answer flags, prompts, timing and trajectory |
| HUD | maxActions, iconImage, iconRank, hp, cover, icons, iconTitle, signature, editHP, budget, changeBudget | Turn lookup, form parsing, bar rounding, placement, flags and refresh |
| Travel | modeLabels, repeatable, mobile, speed, limit, rate, provokes, triggerFeet | Distances, interpolation, action splitting, markers, persisted travel and recovery |
| Spells | templateSelector and template | Click handling, ownership, aiming, geometry, target recording and persistence |

`attach(token, {body, allowed, clear, center, distance, flankGeometry, tolerance, id})` returns a cleanup function. PF2e continues to evaluate team, traits, Gang Up and Off-Guard. Call cleanup when leaving 3D or replacing a token.

`template(message)` returns null or `{kind, size, range, actorId}` for a visible native card. Unbounded range uses Infinity. `editHP(token, delta, relative)` accepts a signed delta and a boolean. Only call it following a permitted explicit edit. It delegates relative changes to native damage handling.

No scene migration or new flag is required.

## Cover extension in 0.1.1

`coverAdvice(from, to, record)` receives an authorized Support observation from a visible HUD or explicit query. It validates the sample counts, grades the single best eye, reads the current directional GM ruling and reports the recognized native circumstance bonus only to an authorized owner or GM. It performs no ray tests. Support 0.4.4 uses the returned detail string directly and can still run without a provider. Earlier Support releases do not expose the on-demand query. See [API v1](API.md).

## Optional 0.1.2 extension

Support 0.4.5 adds a GM-only cached sight read. The provider may subtract identity with `identifiable(observer,subject)` and grant only a location marker with `located(observer,subject)`. Support first checks native permissions and geometric visibility. Apply per observer before combining. An absent observer may be null. The third argument of `state(subject,sees,observer)` is optional. Support 0.4.6 may call `initialAllowance(token,firstMode)` to read a private GM advisory or null. No provider method mutates the path, debits actions or casts rays.

## Optional 0.1.3 door menu

Support 0.4.7 calls `rules.doorMenu({open, token, confirm})` for a valid right-click. Return true synchronously to display the menu. The boolean describes the current door state. The provider receives an owned placeable, no door identity or private metadata. Call `await confirm()` only for an explicit Open or Close. It returns false for a blocked or superseded request. True means the GM published the change or a player submitted it. It cannot guarantee player approval. No new control is registered in the 3D HUD.
