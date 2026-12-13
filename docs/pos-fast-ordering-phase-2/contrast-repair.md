# Shared Warning Text Contrast Repair

This is a separate, one-rule correction found by Phase 2's populated cash fixture.
It does not replace any approved palette value or font.

`frontend/src/style.css` previously used warning-colored text on a translucent
warning background for `.closing-variance.warn` and
`.checkout-split-payment-total.warn`. The former measured 4.07:1 in light mode.
Both now use the existing `--text-primary`; warning background is unchanged.

| Theme | Before | After |
| --- | --- | --- |
| Light | 4.07:1 | 13.43:1 |
| Dark | 8.28:1 | 13.65:1 |

Measured computed colors/composited backgrounds: [variance-contrast.json](variance-contrast.json).
Original whole-app findings: [contrast-before.json](contrast-before.json).
Final whole-app result belongs to the complete Phase 2 evidence: `contrast.json`.

Before left, after right; light above, dark below:

![Original rendered warning before/after](comparison/before-after-variance.png)
