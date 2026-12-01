/**
 * Kinds and formats.
 *
 * People care about what an exhibit lets them do, not which file is inside it. So the
 * viewer groups every file format into a few kinds, each named for how you move around it:
 *
 * - Page: it scrolls. HTML, React components, Markdown and tables.
 * - Picture: it's flat and you zoom and pan. SVG, Mermaid diagrams, images and PDFs.
 * - 3D: you orbit it. CAD parts and meshes.
 * - Board: several screens laid out side by side to compare (a canvas of artboards).
 * - Deck: slides you step through one at a time and present (slides.md or slides.html).
 *
 * The format is what exhibit.json stores as `type`. It is worked out from the entry file
 * when left out, so agents write a file and never have to pick from a list. What the viewer
 * offers (a Source view, hand editing, clicking through, pages) comes from the format's
 * capabilities below, never from checks on the type name.
 *
 * Kinds are open: a later "play" kind (video, audio, replays of agent runs) slots in here.
 */

export const FORMATS = ['html', 'react', 'markdown', 'data', 'svg', 'mermaid', 'image', 'pdf', 'cad', 'canvas', 'slides'] as const;
export type ExhibitFormat = (typeof FORMATS)[number];

export const KINDS = ['page', 'picture', '3d', 'board', 'deck'] as const;
export type ExhibitKind = (typeof KINDS)[number];

export interface KindInfo {
  label: string;
  /** How a person moves around it. */
  gesture: 'scroll' | 'zoom' | 'orbit' | 'arrange' | 'step';
  summary: string;
}

export const KIND_INFO: Record<ExhibitKind, KindInfo> = {
  page: { label: 'Page', gesture: 'scroll', summary: 'Reads top to bottom and scrolls: documents, web pages, dashboards and tables.' },
  picture: { label: 'Picture', gesture: 'zoom', summary: 'Flat and zoomable: drawings, diagrams, images and PDFs.' },
  '3d': { label: '3D', gesture: 'orbit', summary: 'A part or scene you orbit: CAD models and meshes.' },
  board: { label: 'Board', gesture: 'arrange', summary: 'Several screens side by side on a canvas, to compare designs or click through a prototype.' },
  deck: { label: 'Deck', gesture: 'step', summary: 'Slides you step through one at a time and present: reviews, plans, readouts and pitches.' },
};

/** What a format lets people do in the viewer. */
export interface Capabilities {
  /** It has a text form worth showing next to the rendered one (Markdown, Mermaid, raw data, a model's script). */
  source: boolean;
  /** People can edit the entry by hand in the viewer. */
  handEdit: boolean;
  /** Scripts run and people can click through it. */
  interactive: boolean;
  /** Comments can point at one element (a heading, a shape, a node), not just the whole thing. */
  elementComments: boolean;
  /** Comments pin to a spot or a dragged box (on an image, or a page of a PDF), with a snapshot of the area for agents. */
  regionComments: boolean;
  /** It has several pages to move between. */
  pages: boolean;
  /** Agents can write it as text with the exhibit tools (otherwise it goes through `arteffect create`). */
  text: boolean;
  /** It can be presented full screen, one page at a time. */
  present: boolean;
}

export interface FormatInfo {
  kind: ExhibitKind;
  label: string;
  /** File extensions of an entry in this format, lowercase without the dot. */
  extensions: string[];
  /** The entry file when none is given. */
  defaultEntry: string;
  capabilities: Capabilities;
}

const caps = (c: Partial<Capabilities>): Capabilities => ({ source: false, handEdit: false, interactive: false, elementComments: false, regionComments: false, pages: false, text: true, present: false, ...c });

/** File types a 3D exhibit's entry can be: meshes and CAD solids the viewer can show. */
export const CAD_FORMATS = ['stl', 'obj', 'gltf', 'glb', '3mf', 'ply', 'step', 'stp', 'iges', 'igs', 'brep'];

export const FORMAT_INFO: Record<ExhibitFormat, FormatInfo> = {
  html: { kind: 'page', label: 'HTML', extensions: ['html', 'htm'], defaultEntry: 'index.html', capabilities: caps({ interactive: true, elementComments: true }) },
  react: { kind: 'page', label: 'React', extensions: ['jsx', 'tsx'], defaultEntry: 'App.jsx', capabilities: caps({ source: true, interactive: true, elementComments: true }) },
  markdown: { kind: 'page', label: 'Markdown', extensions: ['md', 'markdown'], defaultEntry: 'index.md', capabilities: caps({ source: true, handEdit: true, elementComments: true }) },
  data: { kind: 'page', label: 'Table', extensions: ['json', 'csv', 'tsv'], defaultEntry: 'data.json', capabilities: caps({ source: true, handEdit: true, elementComments: true }) },
  svg: { kind: 'picture', label: 'SVG', extensions: ['svg'], defaultEntry: 'index.svg', capabilities: caps({ elementComments: true }) },
  mermaid: { kind: 'picture', label: 'Diagram', extensions: ['mmd', 'mermaid'], defaultEntry: 'diagram.mmd', capabilities: caps({ source: true, handEdit: true, elementComments: true }) },
  image: { kind: 'picture', label: 'Image', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'], defaultEntry: 'image.png', capabilities: caps({ regionComments: true, text: false }) },
  pdf: { kind: 'picture', label: 'PDF', extensions: ['pdf'], defaultEntry: 'document.pdf', capabilities: caps({ pages: true, regionComments: true, text: false }) },
  cad: { kind: '3d', label: 'CAD', extensions: CAD_FORMATS, defaultEntry: 'model.step', capabilities: caps({ text: false }) },
  canvas: { kind: 'board', label: 'Board', extensions: [], defaultEntry: 'canvas.json', capabilities: caps({ interactive: true, elementComments: true, pages: true }) },
  slides: { kind: 'deck', label: 'Slides', extensions: [], defaultEntry: 'slides.md', capabilities: caps({ source: true, handEdit: true, elementComments: true, pages: true, present: true }) },
};

/** File extensions a deck's entry can have: Markdown or HTML. */
export const SLIDE_EXTENSIONS = ['md', 'markdown', 'html', 'htm'];

/** Is this file name a deck: slides.md, slides.html, or name.slides.md / .html? */
export function isSlidesPath(path: string): boolean {
  const base = path.split('/').pop()!.toLowerCase();
  const m = base.match(/^(?:.+\.)?slides\.([a-z]+)$/);
  return !!m && SLIDE_EXTENSIONS.includes(m[1]);
}

/** Is a deck written in HTML (one <section> per slide), not Markdown? */
export const isHtmlDeck = (entry: string) => /\.html?$/i.test(entry);

/** Scripts a 3D model can be built from. */
const MODEL_SCRIPTS = ['py', 'scad'];

const ext = (path: string) => (path.includes('.') ? path.split('.').pop()!.toLowerCase() : '');

export function kindOf(format: ExhibitFormat): ExhibitKind {
  return FORMAT_INFO[format].kind;
}

/** Formats of one kind, in display order. */
export function formatsOf(kind: ExhibitKind): ExhibitFormat[] {
  return FORMATS.filter((f) => FORMAT_INFO[f].kind === kind);
}

/** The format of a file, from its name: canvas.json is a board, other files go by extension. */
export function formatFromPath(path: string): ExhibitFormat | undefined {
  const base = path.split('/').pop()!.toLowerCase();
  if (base === 'canvas.json' || base.endsWith('.canvas.json')) return 'canvas';
  if (isSlidesPath(base)) return 'slides';
  const e = ext(base);
  return FORMATS.find((f) => FORMAT_INFO[f].extensions.includes(e));
}

/** What a manifest's capabilities are, with the parts that depend on the exhibit (a 3D model's script). */
export function capabilitiesOf(manifest: { type: ExhibitFormat; source?: string; entry?: string }): Capabilities {
  const c = FORMAT_INFO[manifest.type].capabilities;
  if (manifest.type === 'slides' && manifest.entry && isHtmlDeck(manifest.entry)) return { ...c, handEdit: false, interactive: true };
  return manifest.type === 'cad' && manifest.source ? { ...c, source: true } : c;
}

/**
 * Works out an exhibit's format and entry from what a writer gave. A type, if given, wins;
 * then the entry's name; then a model script (3D); then a file with a default entry name;
 * then the only file there is.
 */
export function resolveFormat(input: { type?: ExhibitFormat; entry?: string; source?: string; files: Record<string, unknown> }): { type: ExhibitFormat; entry: string } {
  const paths = Object.keys(input.files);
  if (input.type) return { type: input.type, entry: input.entry ?? FORMAT_INFO[input.type].defaultEntry };
  if (input.entry) {
    const type = formatFromPath(input.entry);
    if (!type) throw new Error(`Can't tell what kind of exhibit "${input.entry}" is. Use one of: ${supportedList()}, or pass type`);
    return { type, entry: input.entry };
  }
  if (input.source && MODEL_SCRIPTS.includes(ext(input.source))) {
    const built = paths.find((p) => CAD_FORMATS.includes(ext(p)));
    return { type: 'cad', entry: built ?? FORMAT_INFO.cad.defaultEntry };
  }
  for (const f of FORMATS) if (paths.includes(FORMAT_INFO[f].defaultEntry)) return { type: f, entry: FORMAT_INFO[f].defaultEntry };
  const known = paths.filter((p) => formatFromPath(p));
  const only = paths.length === 1 ? paths : known.filter((p) => !p.includes('/')).length === 1 ? known.filter((p) => !p.includes('/')) : [];
  if (only.length === 1 && formatFromPath(only[0])) return { type: formatFromPath(only[0])!, entry: only[0] };
  throw new Error(`Can't tell which file to show. Pass entry (the file to show), e.g. one of: ${paths.slice(0, 5).join(', ') || 'no files given'}`);
}

/** One line per format, for tool descriptions and errors: "Page: .html, .md, ...". */
export function supportedList(): string {
  return KINDS.map((k) => {
    const exts = formatsOf(k).flatMap((f) => (f === 'canvas' ? ['canvas.json'] : f === 'slides' ? ['slides.md', 'slides.html'] : FORMAT_INFO[f].extensions.map((e) => '.' + e)));
    return `${KIND_INFO[k].label} (${exts.join(' ')})`;
  }).join('; ');
}
