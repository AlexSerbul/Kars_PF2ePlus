# Directional awareness · private prototype

Use Plus 0.1.3 with Support 0.4.7. The detection interface was introduced in Support 0.4.5. No legacy module or third-party helper is required. Native 2D rendering remains unchanged.

## GM review

Select one observer and target a creature. Bind Stealth Management in Configure Controls or use the API below. The active GM can also supply two current Token placeables directly. The observer comes first. Decisions for another placement of the same actor are independent.

```js
const review = game.modules.get('kars-pf2e-plus').api.detection
const observer = canvas.tokens.controlled[0]
const subject = [...game.user.targets][0]
await review.manage(observer, subject)
```

The GM can set an override, clear it, correct one outcome or confirm discovery. Behind a persistent ruling, the latest calculation keeps changing. Clearing the ruling shows that calculation. A correction replaces a decision once and retires its previous action. The correction ends at discovery or a new reviewed action. A discovery invalidates the old result against this observer alone. Current sight still determines whether an observer can see the subject. Crossing a corner never automatically invalidates a successful Stealth check. No global condition, remembered position or defense change is created.

## Detection API v1

- `get(observer,subject)` returns a frozen active-GM snapshot, otherwise null. Fields include revision, current cached sight or null, native state, calculated state, applied state, override, correction, action, source and review stamp. A missing cached answer remains unknown. The query never requests cover or schedules a ray.
- `apply(observer,subject,snapshot,command)` is an explicit active-GM edit. Await it before further edits. Reopen a stale review. The allowed decisions are `{type:'override',state}`, `{type:'correct',state}`, `{type:'clear'}`, `{type:'discover'}` and `{type:'action',id,state}` for a GM-reviewed outcome with a fresh source ID. States are observed, hidden, undetected and unnoticed. Concealment is separate.
- `manage(observer,subject)` opens the GM dialog. No command is applied on dismissal.

## Access and storage

Foundry's active GM keeps decisions in that browser profile, partitioned by origin, world ID and GM ID. Each directional key contains both placed token UUIDs and therefore its scene. Local data belongs in a dedicated trusted GM profile. Use a disposable world for this prototype. Clearing site data, switching profiles or switching GM accounts does not transfer private records. An opaque generation in a world setting detects missing storage. The client warns and refuses new edits when that generation is missing. Keep backups before testing.

Player requests go to the current GM via recipient-scoped Foundry module sockets. Responses contain a request nonce, current generation and permission codes for the proposed subjects. They carry no cause, roll, subject UUID, position or defense. Recheck ownership, scene, authority, source and request identity. Missing permission blocks presentation when a private generation is active. Native restrictions and Support geometry remain independent vetoes. Combined views use the best permitted presentation across the participating observers. Hidden uses the generic location marker and remains targetable. Undetected and Unnoticed cannot be targeted or inspected in the 3D view.

This controls the Kars presentation only. It cannot retract native Foundry documents already delivered to a player. Do not put private data into document flags. Permanent cross-profile storage is a separate design decision.

## When the GM disconnects

From 0.1.5, a player who stays connected to Foundry can keep the last permitted presentation for a known pair in the current scene while the GM is away. Hidden still shows a location only. Nothing is inferred for a pair without a reply when a private generation exists. Native permissions and visibility, normal sight and the current user's room access still apply. This fallback never issues a roll, unpauses play, opens a door or authorizes an update.

A secure browser can retain opaque positive display hints across a reload in the same tab. It stores at most 4,096 hints in session storage and a consistency marker on the current history entry. Neither is trusted as authorization. The hints contain no raw IDs, positions, actor details or review data. A fresh tab, unavailable secure storage or missing hints leave unverified views masked. A server disconnect clears the hints. A new GM connection requires fresh replies. Privileged review and automation still require the active GM service.
