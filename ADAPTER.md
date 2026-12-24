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
