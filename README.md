# Toward

A private companion app for couples in therapy. It installs on iPhone and Android like a regular app, works offline, and has no accounts or servers.

It has five parts:

- **Prep:** a ten-minute review before each session, covering last session, open follow-ups, flagged moments, skills practice, and three lines from each partner. One tap turns it into that session's notes.
- **Log:** quick notes through the week, like something good, a bid, hitting the loop, a repair, a hard moment, or a skill practice.
- **Sessions:** notes from each therapy session, plus follow-ups with an owner.
- **Us:** a two-minute attachment check-in for each partner, a history chart to see change over time, everyday moments from both sides, and small weekly moves.
- **Skills** (far left, and where the app opens): a pocket DBT coach that follows the TheraHive course: Mindfulness, Distress Tolerance, Emotion Regulation, and Interpersonal Effectiveness, organized by week. "This week" shows what TheraHive is teaching now. Add the week 1 date (Skills, This week, Change) and it moves forward every 7 days; until then it shows a week 1 preview. Each skill has its steps, a timed "Try it now" practice, and a deck of flashcards per module. Every practice is logged with how long it took, what you noticed, and how helpful it was.
  - **Understand it:** a beginner explanation of each skill: what it is, why it works, and when to use it. It's open while a skill is new and folds away once you've practiced it a few times.
  - **Your practice ladder:** three levels per skill (Start here, Everyday, In the moment). You move up as you log that skill (Everyday after 3 practices, In the moment after 8), or move yourself up or back. "Your next practice" rotates through your level's list each time you log. Low "Helpful?" ratings open "If it's not working"; high ones suggest moving up. History shows every skill's level.
  - **Practice plan:** each of the 22 TheraHive weeks has a goal and a short checklist, on This week and under each week in a module. Ticks stay on that phone.

## Install it on your phone

This is a Progressive Web App (PWA). It installs from the browser instead of the App Store.

- **iPhone:** open the link in Safari, tap Share, then **Add to Home Screen**. If you see **Open as Web App**, leave it on.
- **Android:** open the link in Chrome, then tap **Install app** (or menu, then **Add to Home screen**).

Once installed, it opens full screen with its own icon, launch screen, and offline support. Installing also keeps your data safe: iPhone Safari can clear website data after a week without a visit, but Home Screen apps keep it.

## Your data stays on your phone

Everything is saved on the device you use. Nothing is sent anywhere, and the code has no analytics.

- **Each phone has its own copy.** To move data between phones, go to Settings, export a backup, send the file, and import it on the other phone. Importing merges and never erases what's already there.
- **Export a backup now and then.**

## Notion

- **Weekly summary:** on Prep (or in Settings), tap **Copy for Notion** and paste into a new row of the Weekly check-ins database. The top lines match the database columns.
- **Practice log:** on Skills, then History, tap **Export CSV for Notion**. In Notion on a computer, open the Practice Log database, click the ••• menu, choose **Merge with CSV**, and pick the file. Each practice becomes a row with skill, date, minutes, helpfulness, and notes. Merge only new entries, or Notion will add duplicates.

## Check in

- The **Check in** button at the top of Skills asks six one-tap questions (how strong, the feeling, what it's about, the urge, whether it fits the facts, what you need), plus optional context. It suggests one to three skills with reasons, and a reminder to come back to the present.
- Tap a skill to open it; Back returns to your results.
- Every check-in is saved privately on the phone (Skills, Check in, Past check-ins, or Settings). Each can go to Notion.
- **Ask Claude** copies the check-in and opens the Claude project link set in Settings (Your DBT project in Claude), for pasting into a new chat there.
- Questions and how answers point to skills live in `CHECKIN_QS` and `CHECKIN_RULES` in `content.js`. `#skills/checkin` opens a new check-in.

## Getting around

- **Back** sits at the top left and names the screen you came from. Swiping in from the left edge does the same thing, and so does the phone's own back.
- Back returns you to exactly where you were, scrolled to the same spot, even when a link took you to another part of the app.
- Tapping the tab you're already on takes you to that tab's first screen.
- A worksheet you open and leave without typing anything isn't saved.

## Worksheets and private notes

- **Worksheets** (Skills, then Worksheets): fill them out on your phone. They save as you type. Send to Notion opens the iPhone share sheet; pick Notion and your "Worksheets (from Toward)" database.
- **Private on each phone:** worksheets and personal moments are kept in a separate space on the phone (`toward-private-v1`). They are never in the shared backup and never in this repo. Settings, Export a private backup, saves them as a file.
- **Personal moments** come from a private file (Settings, Add a private file). Keep that file out of GitHub.
- **Both partners:** the skills are written in the first person and refer to the other partner with `{sub}`, `{obj}`, `{pos}` in `content.js`. Pronouns come from `DEFAULT_PRONOUNS` in `content.js`. Lines that differ for the partner who reaches and the partner who pulls back are written as `{ reach: "...", pull: "..." }`, and each phone shows the one that fits its person's check-in.

## Links straight to a skill

- `#skills/week` opens this week's TheraHive skill, like `https://xanriks.github.io/toward/#skills/week`
- `#skills/dearman` opens one skill by its id (ids are in `content.js`)
- `#skills/cards` opens the flashcards
- `#skills/ws` opens the worksheets

On iPhone, links open in Safari, not in the Home Screen app. The skill shows up either way, but practice should be logged in the Home Screen app so it's saved to your history.

## Starting over

Tap the gear, then **Erase and start over**. If the app won't open properly, add `#reset` to the end of the link and confirm.

## Updating the app on GitHub

Upload changed files with **Add file**, then **Upload files**, and commit. GitHub Pages republishes automatically in a minute or two. Always bump `VERSION` in `sw.js` when anything changes, so phones load the new version.

## Changing the app

- **Words:** all scenarios, check-in statements, styles, log categories, skills, and flashcards live in `content.js`. Skills follow the TheraHive Pocket Guide and syllabus. When TheraHive changes, update `DBT_SKILLS` there. Beginner explanations, practice ladders and "If it's not working" tips are in `SKILL_LEARN`, the level names in `SKILL_LEVELS`, and the weekly practice plans in `DBT_WEEKS`. How many practices unlock each level is `LEVEL_AT` in `app.js`.
- **Look:** base styles are in `styles.css`. App-feel styles (safe areas, translucent bars, press states) are in `native.css`.

## A note on the check-in

The ten statements are written in the spirit of attachment research (the anxiety and avoidance dimensions of the ECR-R). They are not the official ECR-R. Results are a starting point for conversation, not a diagnosis.

## Files

| File | What it does |
| --- | --- |
| `index.html` | App shell, icons, and launch screens |
| `styles.css` | Base styling |
| `native.css` | Native-app feel |
| `content.js` | All written content |
| `app.js` | App logic and on-device storage |
| `sw.js` | Offline support |
| `manifest.webmanifest` | Install details for Android and iPhone |
| `icons/` | App icons and iPhone launch screens |
