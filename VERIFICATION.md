# Verification · 24 December 2026

Tested Plus 0.1.0 with Support 0.4.3, Editor 0.1.5 v14, Foundry 14.371 and PF2e 8.7.2. The permitted range is Foundry generation 14 with PF2e 8 or newer for Plus only. Compatibility with other builds is simulated at the guard, without live qualification.

## Installed implementation audit

- Foundry client ChatMessage visibility, content visibility and Users.activeGM determine what a client can inspect and who may receive cues. A visible dice message can still be blind. The local socket reconnect notification rebuilds the view. Neither startup nor replay sends a cue.
- PF2e native Token.canFlank, isFlanking and onOppositeSides, the actor's getReach, alliance, conditions, movement speeds and native applyDamage remain authoritative. Interrupt and resource flags retain the existing Support namespace. The provider delegates roll and effect evaluation to the system.
- Native spell card creation supplies casting and spell-cast context. Saving throws and damage use separate messages. Damage application uses damage-taken and appliedDamage. Native undo sets appliedDamage.isReverted.
- Baselines are Support 0.4.2 and Editor 0.1.4. See [ownership inventory](ADAPTER.md). Scene, authoring and public Support API stay at v1.

## Reproduction and results

| Check | Result |
|---|---|
| Node 22, synthetic fixtures | All 11 groups passed including manifest and version boundaries, statistics and status filtering, action and reaction budgets, override restoration, HP delegation, Chat lifecycle, duplicate delivery, permission changes, reconnect, failure isolation and both module orders |
| Support 0.4.2 vs 0.4.3 + Plus | 972 matching route cost and reaction trigger cases across mode, speed, rise, descent and split boundaries. No provider leaves a generic path with no reaction. Support also passed its 19 regression groups with the real provider. |
| Live Plus only | 3D modules disabled. One pending card, no duplicate on edit, no cue and no archive eligibility |
| Live Plus disabled | Support and Editor loaded the gridless v1 board. Build, Walk and Fly available. No provider or own flanking override. |
| Live non-PF2e, isolated neutral-lab 1.0.0 | Support only moved a generic token and targeted a manual area with no provider, action debit or distance override. Editor added a floor and a hazard linked to a generic actor. The draft survived Tab, publication, reload and reopening with Editor disabled. |
| Live all enabled | Support's registered provider is the exact Plus adapter. One GM and one player in separate headless Chrome processes on the isolated loopback instance. |
| Native Fireball | Spend one prepared rank 3 slot. At 4 ft height offset the burst preview changed from four occupants to five when the door opened. The GM and player saw the same recorded five. Retargeting after closing the door picked four and preserved the five original IDs. Reopening selected five again. |
| Native saves, application and undo | Five DC 21 Reflex saves, one damage roll of 19. Fixed reference groups received two full and two half applications (19 and 9). All four reversed, restoring HP and death status. The slot stayed spent. Removing the volume preserved the Chat record. |
| Permissions and replay | Both clients saw 15 semantic transitions for the public sequence. Six minimal cues on active GM and zero on player. A separate blind whisper generated zero author events and one GM-visible pending card. After player reload the spell appeared once on explicit replay and stayed ineligible for archive. |
| Shutdown | Disposable clone only. Stopped host, listener closed, temporary authorization and PID cleared after testing. |

The Fireball fixture deliberately uses the reference's manual target groups even when new dice outcomes differ. It checks native controls, application and undo, without automatic save adjudication. PF2e printed the same two empty-formula parse errors seen in the 0.4.2 trace during half damage. Both half applications and all reversals completed. No fix to the native parser was attempted.

## Limits

No network deployment, production world, external player, load benchmark, gameplay automation, soundtrack or archiver test. The retention checks exercise the API intended for Archive All. Native Chat deletion is unchanged. Authoritative card closure and multi-decision outcomes beyond native evidence require a registered decision reader. Retain reusable spell, attack and damage cards until that evidence exists. See [API v1](API.md).
