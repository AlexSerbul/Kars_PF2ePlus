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
| Sheet and inline areas | Resolve the owning token, row, rank and dimensions, then validate on demand | Accept or decline a single placement request, select targets and persist only on confirmation |

`attach(token, {body, allowed, clear, center, distance, flankGeometry, tolerance, id})` returns a cleanup function. PF2e continues to evaluate team, traits, Gang Up and Off-Guard. Call cleanup when leaving 3D or replacing a token.

`template(message)` returns null or `{kind, size, range, actorId}` for a visible native card. Unbounded range uses Infinity. `editHP(token, delta, relative)` accepts a signed delta and a boolean. Only call it following a permitted explicit edit. It delegates relative changes to native damage handling.

No scene migration or new flag is required.

## Cover extension in 0.1.1

`coverAdvice(from, to, record)` receives an authorized Support observation from a visible HUD or explicit query. It validates the sample counts, grades the single best eye, reads the current directional GM ruling and reports the recognized native circumstance bonus only to an authorized owner or GM. It performs no ray tests. Support 0.4.4 uses the returned detail string directly and can still run without a provider. Earlier Support releases do not expose the on-demand query. See [API v1](API.md).

## Optional 0.1.2 extension

Support 0.4.5 adds a GM-only cached sight read. The provider may subtract identity with `identifiable(observer,subject)` and grant only a location marker with `located(observer,subject)`. Support first checks native permissions and geometric visibility. Apply per observer before combining. An absent observer may be null. The third argument of `state(subject,sees,observer)` is optional. Support 0.4.6 may call `initialAllowance(token,firstMode)` to read a private GM advisory or null. No provider method mutates the path, debits actions or casts rays.

## Optional 0.1.3 door menu

Support 0.4.7 calls `rules.doorMenu({open, token, confirm})` for a valid right-click. Return true synchronously to display the menu. The boolean describes the current door state. The provider receives an owned placeable, no door identity or private metadata. Call `await confirm()` only for an explicit Open or Close. It returns false for a blocked or superseded request. True means the GM published the change or a player submitted it. It cannot guarantee player approval. No new control is registered in the 3D HUD.

## Sheet and inline areas in 0.1.6

In Play, expand a spell on an owned creature's sheet and use its existing placement button. The button uses the spellcasting entry and that row's rank. PF2e still handles Cast, variant selection, damage, saves and sending a spell to Chat. Template placement does not spend a slot or post a card. For linked duplicates, select the intended caster. A sheet or message bound to a particular token takes precedence.

The same bridge supports enriched PF2e area links in descriptions, Chat and journals. Select one owned token when a link has no actor. Support handles aiming, preview, cancellation, placement and removal. For a cylinder, square or ring with no vertical extent, set the height in the 3D panel before confirming. This workflow requests a token area. It never creates a native Region on the user's behalf.

Plus checks the optional v1 Support API at click time. It requires `playing`, checks `supportsArea(spec)` if offered, and cancels the native click only when `beginArea(token, spec, validate)` returns true synchronously. Older Support, native 2D, Build, an unavailable source or an unsupported request retain the native click. No selector is added to Cast or to Chat's existing spell button.

All dimensions are resolved feet. The request contains only `kind`, `size` and applicable `range`, `width`, `innerRadius` or `height`. Size means radius for circular areas, length for cones and lines, and side for squares and cubes. PF2e inline rings measure to the center of a band. Plus converts the native pixel half-width to inner and outer radii. The outer radius is size. No height is fabricated. Support must recheck Play, scene, ownership and the supplied synchronous validator at start and commit. It must cancel stale requests without switching to native placement mid-preview.

## 3D interactions in 0.1.7

Support 0.4.22 can call `await rules.dropItem(token, data, modifiers, valid)` for a 3D hit. Plus checks the current scene, token identity, ownership, visibility, connection and synchronous hit validator before and after resolving the item UUID. A permitted effect or condition goes to the recipient's native actor sheet once with its original payload and Alt and Shift modifiers. A true return means the sheet handled the request. PF2e determines the outcome. There is no second pick, selected-token fallback or direct condition write.

The HUD reads active PF2e conditions, including in-memory grants. A grant follows its parent chain for visibility and expiration. Unidentified effects are hidden from players. A hidden token icon also hides its granted condition from observers. Only PF2e decides which of several grants or manual conditions is active. This policy applies to the 3D ring and leaves native sheets and 2D icons unchanged.

Live public PF2e attack rolls use the optional synchronous `api.faceTarget(source, target)` with current placeables on each client. The source and target come from the native message. A hidden, secret, missing or inconsistent pair is skipped. Support checks local 3D eligibility and animates the shortest turn. The event manager does not replay the turn on reconnect, edits or rerolls. No extra socket message or rotation write is made.

3D token pair ranges use the nearest whole foot after measuring the complete gap. A tie rounds up, with a billionth of a foot of tolerance for floating-point error. Tiny tokens retain their native measurement before rounding. Detaching restores the native method. Path lengths, point measurements and shape boundaries remain precise.

## Combat guides in 0.1.9

The reaction provider checks the current encounter on each query. It must be active, started and on the viewed scene. An encounter without a linked scene must have a turn on the viewed scene. An inactive encounter open in the tracker does not qualify. Step still avoids movement triggers.

Support draws and removes reach rings and warnings. Update Support alongside Plus for the visual change. Native attack reach, flanking, distance and the PF2e sheets remain available outside combat.

## Ghost in 0.1.10

Support owns the GM control, restore state and native hidden flag. Plus reads the boolean `flags.kars-3d-support.ghost` on the token document. The flag excludes a placement as a source, target, observer, reactor, flanker, cover participant or automatic Frightened subject. Restoring it preserves the pre-existing hidden state. Ordinary Foundry hiding and PF2e Hidden remain separate.

Plus suspends PF2e start and end callbacks for a fully ghosted combatant. The GM can still advance its initiative slot. A troop with live segments retains its shared turn. Existing actor effects and world-time durations remain under native rules. This control leaves actor permissions unchanged. Foundry still replicates token documents to clients. Custom scripts can read them.
