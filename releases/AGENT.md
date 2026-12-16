# Prompt: write the release notes for {{VERSION}}

You are preparing arteffect {{VERSION}} for release, in CI. Write its release notes. Nobody
answers questions here: decide, and keep to the rules.

1. Read `releases/WRITING.md` (the format and the house rules) and `schema/release.schema.json`.
   Look at the newest existing `releases/*.json`, its pictures and their `.shot.json` scenes as an
   example of the tone and of what a good picture looks like.
2. Read `{{CONTEXT}}`: everything merged since the last release, newest first. Open the code or
   docs when a change isn't clear from its title.
3. Write `releases/{{VERSION}}.json` (start from `releases/TEMPLATE.json`; if the file exists,
   revise it against the merged changes instead of starting over). Set "date" to {{DATE}}.
   - 3 to 6 major changes a person using the app or CLI will notice, most important first,
     grouping related pull requests into one change. If nothing is big enough, "changes": [].
   - The rest that's worth a line goes in "also" (at most 8), "cli" and "fixes".
   - No action buttons, badges, PR numbers or internal ids. Titles say what you can now do.
   - Explain, don't sell (WRITING.md, Voice): what the person can do now and what it gets them,
     in plain words. No praise words, no "we", no exclamation marks. Read each sentence as the
     person who uses the app: if a word teaches them nothing, cut it.
4. Only once the JSON is written and `check` passes on everything but the pictures: for each
   change take a picture of the **real app**, following
   `releases/skills/app-pictures/SKILL.md` (read all of it first): write a scene
   `releases/{{VERSION}}/<short-name>.shot.json` that opens the screen where the change shows, run
   `node scripts/release-shot.mjs releases/{{VERSION}}/<short-name>.shot.json`, open the PNGs it
   writes and look at them, and fix the scene until the change is plain to see (at most 3 takes
   per scene). Never draw the app
   in HTML: an `.html` picture is only for a CLI-only change, as a terminal transcript.
5. Run `node scripts/release-notes.mjs check {{VERSION}}` and fix everything it reports, until it
   says ok. Then run `node scripts/release-notes.mjs changelog`.

Only create or change files under `releases/` and `CHANGELOG.md` (the app is already built for
`release-shot.mjs`; don't change it to make a picture work). Don't commit, push or open
anything: the workflow does that after you finish.
