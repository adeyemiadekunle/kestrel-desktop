# @kestrel-code/ui

The design system of [Kestrel Desktop](https://github.com/kunemi-group/kestrel-desktop). Its surfaces are quiet and neutral, and its colors are those of a kestrel.

| Color | Its one job |
|---|---|
| `sky` | What is beside the work: the list of sessions |
| `surface` | What the work is on |
| `raised`, `popover` | The part of a control that is chosen, and what opens above the rest |
| `accent`, the rufous back | The one thing to do next, and the bird |
| `slate`, the blue-grey head | Links and the focus, and as `on` a switch that is on |
| `signal`, the yellow ring of the eye | Kestrel waits for the user. Nothing else is yellow |
| `good`, `warn`, `bad` | How something went |

Text in the monospaced font is code, a path or a command. Labels are in sentence case, and buttons say what they do. What Kestrel did before it said something is one quiet line, which opens to the *trail*: its steps, in their order. The bird is next to what it does right now.

## Use it

Without a framework:

```css
@import "@kestrel-code/ui/tokens.css";
@import "@kestrel-code/ui/components.css";
```

With Tailwind CSS 4, which gets utilities such as `bg-k-surface`, `text-k-muted` and `rounded-k-md`:

```css
@import "tailwindcss";
@import "@kestrel-code/ui/tokens.css";
@import "@kestrel-code/ui/tailwind.css";
@import "@kestrel-code/ui/components.css" layer(components);
```

- `@kestrel-code/ui/core` needs no framework: `parseUnifiedDiff`, `applyTheme`, `readStoredTheme`, `kestrelBirdSvg`, `KESTREL_PALETTE`, and what formats tokens, costs and times.
- `@kestrel-code/ui/react` has `Button`, `IconButton`, `Select`, `SuggestField`, `Segmented`, `Switch`, `Badge`, `Tabs`, `Dialog`, `StepGroup`, `Trail`, `ToolCard`, `ThinkingBlock`, `Working`, `LineCount`, `DiffView`, `ContextMeter`, `ContextRing`, `FilePath`, `ApprovalCard`, `QuestionCard`, `ThemeToggle`, `KestrelMark` and `KestrelLogo`.

The theme follows the system. `data-theme="light"` or `"dark"` on the `html` element overrides it. The tests check that all text can be read in both.
