# Navigation icons

Local outlined SVGs for the navigation shell and the Garden walk screen, taken from the approved
[Garden walk milestone 1 design](../../development/garden-walk.md#1-open-and-revisit-a-real-space).
They are custom assets inspired by rounded Material icon geometry, not official Material Symbols.

## Assets

All files are in [`public/icons/navigation/`](../../../public/icons/navigation/):

| Icon                                                        | Use                                                              |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| [`walk`](../../../public/icons/navigation/walk.svg)         | Garden walk destination, garden switcher and gardens in its menu |
| [`gardens`](../../../public/icons/navigation/gardens.svg)   | Gardens destination                                              |
| [`book`](../../../public/icons/navigation/book.svg)         | Plant catalog destination                                        |
| [`menu`](../../../public/icons/navigation/menu.svg)         | Phone bar Menu button                                            |
| [`close`](../../../public/icons/navigation/close.svg)       | Close button of the phone drawer                                 |
| [`chevron`](../../../public/icons/navigation/chevron.svg)   | Garden switcher triggers                                         |
| [`globe`](../../../public/icons/navigation/globe.svg)       | Language toggle label                                            |
| [`tune`](../../../public/icons/navigation/tune.svg)         | Manage gardens menu item                                         |
| [`plus`](../../../public/icons/navigation/plus.svg)         | Create a garden and Add a space                                  |
| [`list`](../../../public/icons/navigation/list.svg)         | Spaces button on the phone                                       |
| [`next`](../../../public/icons/navigation/next.svg)         | Next space                                                       |
| [`check`](../../../public/icons/navigation/check.svg)       | Current space in the space lists                                 |
| [`bed`](../../../public/icons/navigation/bed.svg)           | "Set up a space" empty state                                     |
| [`error`](../../../public/icons/navigation/error.svg)       | Load and save errors                                             |
| [`retry`](../../../public/icons/navigation/retry.svg)       | Try again                                                        |
| [`download`](../../../public/icons/navigation/download.svg) | Catalog download                                                 |
| [`photo`](../../../public/icons/navigation/photo.svg)       | Photos of a catalog download                                     |

Each asset uses a `0 0 24 24` viewBox, a 1.6-unit stroke, rounded caps and joins, a transparent
background, and `currentColor`, so the containing element controls the colour. No fonts or
external resources are required.

## Angular Material integration

The `navigationIcons` list in [`app.config.ts`](../../../src/app/app.config.ts) registers every
file once in an application initializer with `MatIconRegistry.addSvgIconInNamespace` under the
`hortinis` namespace. Only these fixed, repository-owned URLs are trusted, never user-provided
values. Components import `MatIcon` and use the namespaced name:

```html
<mat-icon svgIcon="hortinis:walk" />
```

Add a new icon to both the folder and `navigationIcons`. Keep visible labels beside decorative
icons, and give icon-only buttons an accessible label.

The service worker prefetches `/icons/navigation/*.svg` in the application asset group of
[`ngsw-config.json`](../../../ngsw-config.json), so every icon works on its first offline use.
