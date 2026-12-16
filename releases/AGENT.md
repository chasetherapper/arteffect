# Prompt: write the release notes for {{VERSION}}

You are preparing arteffect {{VERSION}} for release, in CI. Write its release notes. Nobody
answers questions here: decide, and keep to the rules.

1. Read `releases/WRITING.md` (the format and the house rules) and `schema/release.schema.json`.
   Look at the newest existing `releases/*.json` and its pictures as an example of the tone.
2. Read `{{CONTEXT}}`: everything merged since the last release, newest first. Open the code or
   docs when a change isn't clear from its title.
3. Write `releases/{{VERSION}}.json` (start from `releases/TEMPLATE.json`; if the file exists,
   revise it against the merged changes instead of starting over). Set "date" to {{DATE}}.
   - 3 to 6 major changes a person using the app or CLI will notice, most important first,
     grouping related pull requests into one change. If nothing is big enough, "changes": [].
   - The rest that's worth a line goes in "also" (at most 8), "cli" and "fixes".
   - No action buttons, badges, PR numbers or internal ids. Titles say what you can now do.
4. For each change make a picture, `releases/{{VERSION}}/<short-name>.html`: an HTML fragment
   built from a template in `releases/kit/pictures/` or an earlier release's pictures, showing
   what the person will see. Use fictional project names. No scripts, `<style>` or network.
5. Run `node scripts/release-notes.mjs check {{VERSION}}` and fix everything it reports, until it
   says ok. Then run `node scripts/release-notes.mjs changelog`.

Only create or change files under `releases/` and `CHANGELOG.md`. Don't commit, push or open
anything: the workflow does that after you finish.
