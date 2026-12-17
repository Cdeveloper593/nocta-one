# 003 — Press feedback on every control, hover only for real pointers

- **Status**: DONE
- **Commit**: none at audit time (the project was not a git repository; the first commit follows)
- **Severity**: MEDIUM
- **Category**: Physicality, Accessibility
- **Estimated scope**: 1 file, about 20 lines

## Problem

```css
/* src/styles/main.css:25, 62, 67, 82 — current */
.bar__action:hover { background: var(--color-paper-3); border-color: var(--color-muted); }
.btn:hover { background: var(--color-ink); }
.btn:active { background: var(--color-ink-2); transform: translateY(1px); }
.switch:hover { background: var(--color-paper-3); border-color: var(--color-muted); }
.finish:hover { background: var(--color-paper-3); border-color: var(--color-muted); }
```

Hover is ungated, so on a phone the first tap leaves the button looking hovered. Press feedback is a 1px nudge on one
control and a colour change on the others.

## Target

```css
@media (hover: hover) and (pointer: fine) {
  .bar__action:hover, .switch:hover, .finish:hover { background: var(--color-paper-3); border-color: var(--color-muted); }
  .btn:hover { background: var(--color-ink); }
}
.bar__action:active, .switch:active, .finish:active, .btn:active { transform: scale(0.97); } /* plus each control's existing :active colour */
/* each control's transition list gains: transform var(--dur-micro) var(--ease-out)  (120ms, cubic-bezier(0.16, 1, 0.3, 1)) */
```

The hover block must come before every `:active` and `[aria-checked="true"]` rule so those win on equal specificity.

## Steps

1. `src/styles/main.css`: add the media block immediately after the `.skip` rules.
2. Delete the four ungated `:hover` rules.
3. Add `transform: scale(0.97)` to the four `:active` rules and `transform var(--dur-micro) var(--ease-out)` to their `transition` lists.

## Boundaries

- Do not change the switch thumb or track transitions (220ms, already correct).

## Verification

- **Mechanical**: `npm run build`; `rg ":hover" src/styles/main.css` shows only the media block.
- **Feel check**: press and hold each control: it should shrink on pointer-down, not on release. Emulating touch must leave no stuck hover. In the Animations panel at 10% speed the scale should start at once and ease out.
- **Done when**: every control shows the same press response and no hover style fires on touch.
