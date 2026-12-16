# The staged library for release pictures

`scripts/release-shot.mjs` builds a throwaway home with three fictional projects from `examples/`,
then copies these over them, so the screens it photographs look lived in:

- `<project>/exhibits/...`: extra exhibits for that project (a Markdown plan, a Board with
  pictures and live artboards).
- `app/`: the landing-page project's "running app", served on a local port while the script runs.
  `{{APP_URL}}` in any staged file becomes its address, so live boards show it.

Everything here is made up: the product is "Fernway", a notes app. Never use a real project,
company or person.
