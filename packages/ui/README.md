# @kestrel-code/ui

The design system of [Kestrel Desktop](https://github.com/adeyemiadekunle/kestrel-desktop). Its colors are those of a kestrel, and of the sky it hovers in.

| Color | Its one job |
|---|---|
| `sky` | The frame of the window, around the work |
| `surface` | The sheet that the work is on |
| `accent`, the rufous back | The one thing to do next, and the bird |
| `slate`, the blue-grey head | What is chosen, and links |
| `signal`, the yellow ring of the eye | Kestrel waits for the user. Nothing else is yellow |
| `good`, `warn`, `bad` | How something went |

Text in the monospaced font is code, a path or a command. Labels are in sentence case, and buttons say what they do. A step is one line on the *trail*, the line that shows what Kestrel did in its order, with the bird at its end while it works.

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
- `@kestrel-code/ui/react` has `Button`, `IconButton`, `Select`, `Switch`, `Badge`, `Tabs`, `Dialog`, `Trail`, `ToolCard`, `ThinkingBlock`, `DiffView`, `ContextMeter`, `ApprovalCard`, `QuestionCard`, `ThemeToggle` and `KestrelMark`.

The theme follows the system. `data-theme="light"` or `"dark"` on the `html` element overrides it. The tests check that all text can be read in both.
