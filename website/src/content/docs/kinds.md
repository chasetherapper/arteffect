---
title: Exhibit kinds
description: Page, Picture, 3D, Board and Deck, and the file formats each one takes.
---

You never pick a file type. The format comes from the entry file's name, and the viewer groups formats into five kinds, each named for how you move around it.

| Kind | You | Formats |
| --- | --- | --- |
| Page | scroll | HTML, React components (`.jsx`, `.tsx`), Markdown, tables (`.json`, `.csv`, `.tsv`) |
| Picture | zoom, pan and pin comments | SVG, Mermaid (`.mmd`), images, PDF |
| 3D | orbit | STEP, STL, OBJ, glTF/GLB, 3MF, PLY, IGES, BREP, optionally built from a CadQuery or OpenSCAD script |
| Board | arrange and compare | `canvas.json`: pages of artboards, each an HTML file |
| Deck | step through and present | `slides.md` or `slides.html` |

## Let the agent look it up

Agents look up what to make instead of memorizing it:

```sh
arteffect kinds "compare three pricing page options"
arteffect kinds show deck
```

The `exhibit_kinds` MCP tool does the same. It returns the best-fitting guide with the files to write, the rules, and a working example.

## Page

Reads top to bottom and scrolls: documents, web pages, dashboards and tables. React exhibits are bundled locally with esbuild, so they need no network. Markdown is rendered safely.

## Picture

Flat and zoomable: drawings, diagrams, images and PDFs. SVGs are shown as images, so embedded scripts never run.

## 3D

A part or scene you orbit: CAD models and meshes. A model can be built from code. Set `source` to the CadQuery (`.py`) or OpenSCAD (`.scad`) script, and `arteffect build <id>` reruns it and saves the exported model as a new version.

## Board

Several screens side by side on a canvas, to compare designs or click through a prototype. The entry is a `canvas.json`; see [Canvas format](/docs/exhibits#canvas-format).

## Deck

Slides you step through one at a time and present: reviews, plans, readouts and pitches.

- **`slides.md`**: Markdown with a line of `---` between slides. A line starting `Note:` begins that slide's speaker notes. Layout hints go in a comment at the top of a slide: `<!-- .title -->` (cover), `<!-- .ink -->` (dark), `<!-- .big -->` (one big number), `<!-- .center -->`.
- **`slides.html`**: your own design, one top-level `<section>` per slide, notes in `<aside class="notes">`.

Every slide is laid out at 1920 × 1080 and scaled to fit. A `theme.css` next to `slides.md` loads after the default theme. Comments carry the slide number. `arteffect export <id>` saves a deck as a PDF.

```md
<!-- .title .ink -->
# Launch review

What shipped, what we learned

---

## Four things today

1. What shipped
2. Load time
3. Usage

Note: Keep this quick.
```
