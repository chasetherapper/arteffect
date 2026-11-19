# Conformance fixtures

Cases for `arteffect conformance` (docs/exhibits-folder.md, "Checking conformance").

- `valid/` must pass with no warnings: `valid/exhibits/` is an exhibits/ folder and
  `valid/comments.json` a comment threads file.
- Each folder in `invalid/` must fail. It holds either an `exhibits/` folder or a
  `comments.json`, plus `expect.json`: `{"errors": [...]}`, fragments that must each appear
  in the reported errors.

History checks need a git repo, so they are built in `test/conformance.test.ts` instead.
