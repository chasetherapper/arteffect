# Prompt: write the release notes for {{VERSION}}

You are preparing arteffect {{VERSION}} for release, in CI. Write its release notes. Nobody
answers questions here: decide, and keep to the rules.

1. Read `releases/WRITING.md` (the format and the house rules) and `schema/release.schema.json`.
   Look at the newest existing `releases/*.json` as an example of the tone.
2. Read `{{CONTEXT}}`: everything merged since the last release, newest first. Open the code or
   docs when a change isn't clear from its title.
3. Write `releases/{{VERSION}}.json` (start from `releases/TEMPLATE.json`; if the file exists,
   revise it against the merged changes instead of starting over). Set "date" to {{DATE}}.
   - 3 to 6 major changes a person using the app or CLI will notice, most important first,
     grouping related pull requests into one change. If nothing is big enough, "changes": [].
   - The rest that's worth a line goes in "also" (at most 6, one short line each), "cli" and "fixes".
   - No action buttons, badges, PR numbers or internal ids. Titles say what you can now do.
   - Explain, don't sell (WRITING.md, Voice): what the person can do now and what it gets them,
     in plain words. No praise words, no "we", no exclamation marks. Read each sentence as the
     person who uses the app: if a word teaches them nothing, cut it. One idea per sentence and
     at most three things in a list: lead with what matters most and leave the rest out.
4. Don't make pictures: they are taken after you finish. For each change, set "picture" to
   `{{VERSION}}/<short-name>.png`, where the name says which screen of the app shows the change
   (`github-dashboard`, `new-tab-page`, `settings-projects`). Don't create the file.
5. Run `node scripts/release-notes.mjs check {{VERSION}} --text-only` and fix everything it reports, until
   it says ok. Then run `node scripts/release-notes.mjs changelog`.

Only create or change files under `releases/` and `CHANGELOG.md`. Don't commit, push or open
anything: the workflow does that after you finish.
