# Kars PF2e Plus

Kars PF2e Plus provides a local, permission-filtered Chat event API for Foundry VTT and an optional rules adapter for [Kars 3D Support](https://github.com/AlexSerbul/Kars_3D_Support).

## Install

In Foundry Setup, open Add-on Modules, choose Install Module and paste the [latest manifest URL](https://github.com/AlexSerbul/Kars_PF2ePlus/releases/latest/download/module.json).

```text
https://github.com/AlexSerbul/Kars_PF2ePlus/releases/latest/download/module.json
```

Enable Kars PF2e Plus in Manage Modules and reload the world. Version 0.1.0 requires Foundry generation 14 and Pathfinder Second Edition 8 or newer. Live tests used Foundry 14.371 and PF2e 8.7.2. Other builds have not been tested live.

## What it does

- Standalone, Plus observes authorized Chat messages and exposes their current state, replay and a minimal active-GM roll cue through [events API v1](API.md). No other Kars module is required.
- With [3D Support 0.4.3](https://github.com/AlexSerbul/Kars_3D_Support/releases/tag/v0.4.3), Plus provides PF2e statistics, conditions, HP controls, action and reaction eligibility, movement costs, melee integration and native spell template placement. The 3D runtime handles rendering and geometry. See the [adapter contract](ADAPTER.md).
- Rolls, saves, damage application, undo and access control remain native. Plus adds no automatic casting, playback or archiving. Existing actions still use native documents and established Support flags.

Disable Plus and reload to return to generic 3D. Native sheets and Chat remain available. Older Support 0.4.2 has its own PF2e logic. Plus does not install a second set of overrides there.

## Checks

Run `node --test` with Node 22+ in a source checkout. No package installation or network access is required. See [verification and known limitations](VERIFICATION.md).
