# Recall Shelf

Recall Shelf is an installable, browser-based flashcard workspace for desktop and iPhone. The guest workspace opens with sample decks. A newly created Supabase account starts with an empty collection. Guest data stays on the browser until you use **Copy this device’s guest decks** or restore a backup while signed in.

## Run locally or deploy

No build step or package installation is needed. Serve the contents of `dist/` as static files over HTTPS in production. Test on loopback with:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:4173/`. For iPhone installation, open the HTTPS address in Safari and choose **Share → Add to Home Screen**. The installed app keeps a local copy of the signed-in workspace and can review offline after the first online visit. Sync resumes when the app reconnects or returns to the foreground.

## Connect your Supabase project

1. Run `supabase/schema.sql` in the Supabase SQL Editor. It adds one authenticated workspace table with row-level security and a revision-checked sync function. Run it using the SQL Editor's default privileged role.
2. In Supabase Authentication settings, enable the Email provider. Set **Site URL** and an allowed **Redirect URL** to the exact URL you will use, including the trailing slash.
3. In Recall Shelf, open **Guest → Connect to Supabase** and enter your project URL and publishable key. Choose **Create account**. Confirm your email if the project requires it. Sign in with the same email on desktop and iPhone.
4. Browser-specific connection overrides are stored separately on each device. The defaults in `dist/config.js` apply to new browsers and installations. Use a publishable or legacy anon key for browser configuration.
5. Review a card on desktop. Sign in on your iPhone and open **Statistics** to check that the review synced. From **Account & sync**, **Sync now** checks immediately.

This implementation uses IndexedDB and a revisioned Supabase JSON workspace. Independent edits merge by record, and reviews of the same card from two devices are replayed in timestamp order. Simultaneous edits of the same note or deck use the device's pending edit when it syncs. The cloud payload limit is 20 MB and the per-attachment limit is 950 KB. Keep full backups of large collections.

## Study and imports

- Active recall with Again, Hard, Good, and Easy, interval previews and keyboard shortcuts. FSRS-6 adjusts intervals using each card’s recall history. Per-deck settings control desired retention, new/review limits, learning/relearning steps, maximum interval, leeches, sibling burying, and queue order. Train FSRS-6 weights locally from eligible review history. Training uses a held-out set of cards to check whether fitted parameters improve recall predictions.
- Nested decks, searchable tags and states, flags, suspend, bury, manual due dates, undo, bulk edits, and custom practice or scheduling sessions. Note types include basic, reversed, cloze, typed answers, and image occlusion. Attach local images, audio, or video to notes.
- Upload CSV, TSV, TXT, Markdown, JSON, Excel `.xlsx`, or Anki `.apkg`/`.colpkg`. Pasted lists accept one card per line, question/answer pairs, or delimited rows. For structured lists use `Front,Back,Tags,Extra,Deck` or common aliases such as Question and Answer. Use `::` in a deck name for subdecks. Unicode symbols are preserved.
- Excel imports the first worksheet. Anki package import is content-oriented: it reads note fields, deck names, tags, and supported small attachments, recognizes common note types, and creates a fresh FSRS schedule. Custom Anki templates, add-ons, package review logs, and third-party deck marketplace access are outside the current implementation. Use Recall Shelf JSON backups to move your complete scheduling and review history between deployments.

References are [Anki’s study manual](https://docs.ankiweb.net/manual/studying), [Anki’s FSRS deck options](https://docs.ankiweb.net/manual/deck-options#fsrs), [Open Spaced Repetition’s TypeScript scheduler](https://github.com/open-spaced-repetition/ts-fsrs), and [Supabase Auth](https://supabase.com/docs/guides/auth). Bundled library and font notices are in `dist/licenses/`.

## Dashboard artwork

The built-in image generation tool made `dist/assets/flashcards.jpg`. Prompt used:

> Create a landscape editorial 3D product illustration for the right side of a cobalt blue flashcard study dashboard hero. Background absolutely flat vibrant royal cobalt #2448e9, edge to edge, with the main objects centered in frame so all edges have breathing room. A small dynamic stack of three thick matte study flashcards floating in studio light: front rounded pastel ice-blue card turned about 11 degrees clockwise with a simple embossed royal-blue four-point sparkle symbol in the middle, warm pale apricot card behind it offset left and down, violet card behind both offset right, small soft shadows. One floating pale-blue four-tip sparkle up left, two thin light periwinkle orbit lines sweeping behind the cards, one small apricot accent dot. Strong minimal geometry, playful yet premium, subtle material grain and no gradient on the background. Full object visible, wide landscape with graceful empty border. No text, letters, people, numbers, logos or watermarks.
