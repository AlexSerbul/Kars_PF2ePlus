# Interface · 0.1.4

These controls extend a native PF2e world. No legacy module or external helper is required. Use a disposable world and a dedicated GM profile. Keep sight, targeting, action tracking and the 3D HUD under Support's control.

## Try a check

1. In Configure Controls, bind **Stealth actions** for a player or GM and **Stealth Management** for the GM. Both start unbound. Select one owned creature and open Stealth actions. A macro can also call `game.modules.get('kars-pf2e-plus').api.actions()`.
2. Choose Hide, Seek or Sneak. This opens the native PF2e check with the appropriate statistic and secret intent. Check the native visibility choice. Cancelling does nothing. Native checks created outside this menu qualify when their context identifies the action and the placed speaker on this scene.
3. As active GM, open the Chat check. Choose **Review check**. Pick one observer for Hide or Sneak, or one subject for Seek. The current target is preferred. Confirm the starting state and degree. A degree is suggested only for a matching native target. Confirm applicable cover or concealment. Check for duplicate bonuses independently. A missing sight sample is unknown.
4. Inspect the proposal before applying. Select **Review another** to add another pair while the check is eligible. The historical degree and state remain next to that observer's name. A later revision can have a different live ruling. Click the name to review it. Native dice, the original message ID, reroll and other system controls remain in place.
5. For Sneak use one secret check, bind the next move, then make the move normally. Review the actual endpoint and confirm maintained cover with the GM. Use **Finish Sneak** once all observers are handled or to close an interrupted plan. The advisory allowance can differ from tracked costs. See [Stealth](STEALTH.md).

## Review and permissions

The GM can also select one observer and target one subject, then invoke Stealth Management. Compare calculated awareness, current applied state, sight, native state, last decision and revision. A correction updates the underlying result once. An override persists above it until cleared. Confirming discovery retires just that observer's prior Stealth result. Changing scenes or losing authority can interrupt a review. Reopen a stale review before deciding.

These controls use the same [private browser storage](DETECTION.md) as detection. Results are keyed by check and placed pair, never by a shared actor. They do not travel with Chat exports or appear in shared Chat fields. Losing the profile can block further edits. The private prototype has no cross-profile recovery or automatic pruning of old result history.

For existing [decision records](DECISIONS.md), the GM sees per-request status, current owner and permitted commands. A current matching token and verified native check can supply a name and degree. The GM may offer a pending request, claim GM work, reassign a changed owner, cancel unfinished work or finish an already resolved record. The owning player sees a claim button only on an authorized visible card. Submitting a claim sends a request. Confirm its resulting state on the GM. Reoffer after interruption. Evidence-bound retry, native roll association, reroll replacement and source-specific reversal stay with the originating integration through the API. No generic button can infer those links.

## Doors

With Support 0.4.7, right-click a visible adjacent door with one owned creature selected. Choose the available Open or Close action, or cancel. The current Support request handler checks position, selection and scene state again. A player submission can still be refused. Existing left-click behavior remains available. Locks, keys, peeking, automatic movement, bulk reveals and automated effects are outside this preview.

## Visual scope

The owner modules provided the comparison layouts for observer rows, colored degrees, amber override labels, decision summaries and door actions. Plus uses its own scoped CSS, Foundry icons and dialogs, and English and Ukrainian labels. It omits private defenses, margins and lock metadata. It reviews one pair at a time. No legacy hook, third-party code, stylesheet, image or compendium is bundled.
