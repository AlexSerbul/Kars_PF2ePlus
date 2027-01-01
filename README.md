# Kars PF2e Plus · 0.1.15

For manual testing in a backed-up world. Requires Foundry generation 14 and Pathfinder Second Edition 8 or newer. Kars 3D Support is optional.

Use a dedicated GM browser profile. This prototype keeps private data in the original GM browser and stores only opaque generation values in Foundry world settings. A missing profile blocks edits and can restrict player visibility. Do not use a shared GM and player profile. See [storage and privacy](DETECTION.md).

With the disposable instance stopped, back up its world and prior module folders outside Data. Extract the test archives into Data/modules, enable both modules in a PF2e world and reload. For standalone testing enable Plus alone. To roll back, stop the instance and restore the previous world and module folders.

## Chat portraits in 0.1.15

The GM can enable **Game Settings → Configure Settings → Kars PF2e Plus → Use Actor Portraits in Chat**. This world setting starts off. It updates existing and new public PF2e speaker images for everyone, including players joining later. Turn it off to restore the original Chat images. Private messages, masked speakers and unavailable portraits keep their native images. This setting leaves board tokens and saved messages untouched.

## Music Director in 0.1.14

Use the [Foundry manifest](https://github.com/AlexSerbul/Kars_PF2ePlus/releases/latest/download/module.json) to install or update Plus in Setup. Enable Plus and the optional [Music Director](https://github.com/AlexSerbul/Kars_MusicDirector/releases/latest) in a PF2e test world and reload. The active GM starts music in Playlists. Listeners may need to click in Foundry to enable audio.

- With a compatible Music Director and music pack, set an explicit navigation name for the active scene. Start music, then activate a differently labeled scene. The GM receives only the public navigation label. A blank label returns no location. Viewing an inactive scene privately does not change the table music.
- Try a public spell cast, advance a visible encounter by one round and mark a visible combatant defeated. [These optional signals](API.md#optional-scene-and-public-event-callbacks-in-plus-0114) exclude private casts, information-only posts, edits and hidden or mixed encounters. Each music pack decides which events to use.
- With Music Director 0.1.4 or later, switch **Events on**. Apply three public hits worth 20% of the same creature's maximum HP each in one combat round. The third hit should produce an accent. Apply healing worth at least 50% of maximum HP to hear a separate response. Outside combat, each direction uses a rolling 15 seconds.
- Try a public critical success, critical failure and dying recovery check. The [five optional cues](API.md#optional-public-moments-in-plus-0113) carry no names, HP or roll totals. The recovery accent represents the check itself. Raw damage rolls and manual HP changes alone do not count.
- To check difficulty, keep automatic adjustments enabled. Start a public fight with four level 5 party characters and a level 7 hostile NPC. Add a second level 5 hostile NPC, then mark that reinforcement defeated. With standard proficiency rules, [current difficulty](API.md#optional-current-difficulty-in-plus-0112) should move from moderate to severe and back. Try starting music mid-fight, too.
- The active GM receives the rating locally. The music can suggest changing danger. Plus shares no actor names, levels or XP with listeners. If PF2e cannot rate a public encounter, the local rating is unknown. No victory or defeat is inferred.
- Begin and end an active encounter on the active scene with all participants publicly visible. A hidden, secret, ghosted or missing placement suppresses the transition. An already running encounter does not replay its start after reload.
- Try a blind GM roll and then a public check within 30 seconds. Music Director can increase the strength of the later accent. Listeners may infer extra activity. The blind roll itself triggers no shared update, and Plus sends no private details to other clients.
- The [event API](API.md#music-director) keeps the original public roll subscription. Plus also works without Music Director.

## Features

- With a Ghost-enabled version of 3D Support, the GM can right-click a miniature in Play and choose **Ghost token**. Click the GM-only ghost marker to restore the previous visibility. This affects a single token. Other placements of the same actor keep working.

- [Combat guides](ADAPTER.md#combat-guides-in-019) limit movement reaction warnings to active encounters on the current scene. Update Kars 3D Support alongside Plus to hide reach rings during exploration.

- [Encounter settings and personal roll summary](AUTOMATION.md) include automatic Frightened reduction when the source and turn are unambiguous, GM undo for the last eligible change, and compatibility diagnostics.

- Review your public Trip, Grapple and Escape results and link your own native saves to a specific spell card. Bind **My conditions and effects** to inspect visible grants. Save links are personal and temporary. Third-party module compatibility is unverified.
- With 3D Support 0.4.22, drag **Spell Effect: Haste** from Chat onto an owned miniature. PF2e grants Quickened for the effect's duration. Dropping the separate Quickened link applies the condition directly. Use one link for the intended result.
- Public attack rolls turn the attacking miniature toward its visible target in Play, including on a miss. 3D token distances round to the nearest foot, with half feet rounded up. See [3D interactions](ADAPTER.md#3d-interactions-in-017).

- [Sheet and inline templates](ADAPTER.md#sheet-and-inline-areas-in-016) use the existing PF2e placement controls in 3D Play when Support offers the area API. Expand the spell row to preview its area without casting. Select an owned caster for a journal link. Native 2D controls remain available without Support.

- Bind **Fear actions** for [Scare to Death, Demoralize and Disturbing Knowledge](FEAR.md). The acting player rolls and activates the result. The target controller handles a required save.

- [Directional detection](DETECTION.md) provides separate observer decisions, a GM review dialog, persistent overrides and revision-checked corrections. It reuses authorized 3D sight and never changes native 2D visibility.
- [Hide, Seek and Sneak](STEALTH.md) use existing native checks and explicit GM decisions. Advisory Sneak marks can differ from the current tracker.
- [Decision records](DECISIONS.md) cover owner claims, failures, retry, rerolls and per-source reversals. Consumers initiate each step.
- [Stealth and decision controls](INTERFACE.md) extend native Chat, offer GM review and add optional action menus. Support handles 3D door controls.

## What it does

- Standalone, Plus observes authorized Chat messages and exposes their current state, replay and a minimal active-GM roll cue through [events API v1](API.md). No other Kars module is required.
- With 3D Support 0.4.22, Plus provides PF2e statistics, conditions, HP controls, action and reaction eligibility, movement costs, melee integration and native spell template placement. The 3D runtime handles rendering and geometry. See the [adapter contract](ADAPTER.md).
- Rolls, saves, damage application, undo and access control remain native. Plus adds no automatic casting, playback or archiving. Existing actions still use native documents and established Support flags.

Disable Plus and reload to return to generic 3D. Native sheets and Chat remain available. Older Support 0.4.2 has its own PF2e logic. Plus does not install a second set of overrides there.

## Checks

Run `node --test` with Node 22+ in a source checkout. No package installation or network access is required.
