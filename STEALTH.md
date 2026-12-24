# Review native checks · 0.1.4

Plus reads existing PF2e Chat checks. The active GM reviews a directional pair, using observer first and subject second. No rolls, arithmetic changes, condition writes, targeting grants, movement or payment are performed by these methods. Use the native PF2e controls or [Stealth actions](INTERFACE.md) to make a check. The check must identify its actual placed token and scene. Use another native check for a new action.

```js
const { stealth } = game.modules.get('kars-pf2e-plus').api
const review = stealth.review(observer, subject, check.id, {
  degree: 'success', cover: 'Standard', prior: 'observed'
})
// Inspect the recommendation before deciding whether to run the next line.
if (review?.state) await review.apply()
```

The example arguments represent GM-adjudicated evidence. Choose the degree for each observer using the native result and applicable DC. Omit degree only when the native check identifies the opposed token and records a degree. The supported values are criticalSuccess, success, failure and criticalFailure. Never add a second circumstance bonus to a roll. The API returns no player DC, no private total and no modifier. A proposal with a null state needs further evidence. The GM can resolve uncertainty separately in [Stealth Management](DETECTION.md).

- **Hide** uses the subject's skill check. A request may obtain on-demand cover. Use the GM-confirmed grade or concealment when Support is unavailable. Success with standard or better cover or concealment can move Observed to Hidden. Preserve stronger protection. Review the same message independently for other observers.
- **Seek** uses the observer's Perception check. Failure preserves the prior state. Success improves Undetected to Hidden or Hidden to Observed when sight permits. Critical success can reach Observed with sight. Without authorized cached sight the GM must confirm sight manually. Concealment remains separate.
- **Sneak** uses the subject's existing secret check. In the GM browser call `await stealth.prepare(subject,check.id)` once before movement. The default allowance is half land Speed. Supply the actual allowance in feet as the third argument for an exception. Replanning does not reroll, consume or spend. Support 0.4.6 reads only the first Stride allowance. With Speed 30 over 55 feet the advisory marks are 15, 45 and 55, while the existing tracker retains two actions of 30 and 25. A player-side preview of a GM-private check is outside this prototype.

After an actual native move, the active GM can review Sneak with the prior awareness at the start, degree, cover or concealment at the Sneak endpoint, `maintained` boolean for sustained cover and `endpointConfirmed:true`. Confirm the actual endpoint, including early stops or a route extending into Stride. Maintained cover is evidence for adjudicating the degree. The module adds no bonus. Finish or abandon the binding with `await stealth.close(subject,check.id)` after reviewing affected observers. A closed check cannot be recycled. A GM-only native roll must have GM authorship and only GM recipients. Blind rolls must have only GM recipients.

The move notification marks the binding for review. It does not prove the Sneak endpoint was reached, apply a result, change the route or consume an action. Movement without the active GM, a deleted message, a changed placement or an interrupted save requires manual reconciliation. Automatic path sampling, synchronized spending and automatic attacks remain outside this checkpoint.
