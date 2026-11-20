# Exhibits

This folder holds exhibits: pages, dashboards, documents, diagrams, data and 3D models made
for this project, often by coding agents, and kept here so they can be reviewed and versioned
with the code.

Each exhibit is one folder with an `exhibit.json` manifest:

```
exhibits/
  launch-dashboard/
    exhibit.json      # {"specVersion": "0.1", "id": "launch-dashboard-3f2a1c", "name": "Launch dashboard", "type": "html", "entry": "index.html"}
    index.html
```

For agents: make new exhibits here, one folder each, with a manifest that has a stable `id`
(lowercase letters, digits and dashes), a `name`, a `type` (html, markdown, svg, data,
canvas, cad or mermaid) and the `entry` file to show. Edit an exhibit's files in place;
don't rename its id. Comments and per-save history are kept outside this folder.

Spec: https://github.com/chasetherapper/arteffect/blob/main/docs/exhibits-folder.md
