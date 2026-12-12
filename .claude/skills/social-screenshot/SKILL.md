---
name: social-screenshot
description: Make a social-media screenshot of a Curated guide or itinerary (iPhone frame, 4:5, maroon background, cuRATED. logo) and build the guide/itinerary behind it. Use when the owner asks for an "xmas guide screenshot", "winter things to do screenshot", "screenshot for Instagram/the last slide", or to turn a list of places into a guide and a post image.
---

# Social screenshot of a guide or itinerary

The owner posts these on social media. The image must be **the real app**, not a mock-up
list. Everything below was asked for by the owner while making the Christmas guide, so do it
by default without being asked again.

## Steps

1. **Build the guide in the app first** (see `docs/guides.md`). Add missing places with
   `node --env-file=.env.local scripts/add-places.mjs "Name" ...`, then insert the guide and
   `guide_places` in Supabase. The image is a screenshot of the live page, so the guide has to
   exist and be published first.
2. **Fix the data before the screenshot** (checklist below).
3. **Generate the image:**
   `node scripts/social-screenshot.mjs --guide <slug> --out <name>` (or `--plan <id>`).
   It saves `~/Desktop/curated-social/<name>-iphone-4x5.png` (2160x2700). Needs the tester
   login in `.tester/` for guides (`node scripts/tester/login.mjs`).
4. **Look at the image yourself** before saying it is done, then `open` it in Preview.
5. Say what you changed in the data, because it is shared with the rest of the app.

## Format (do not change unless asked)

- Same format as the owner's approved `itinerary-iphone-cards-4x5.png`: real app page, big
  cards, inside an iPhone frame on a maroon (#3A0B14) 4:5 canvas.
- The **cuRATED.** logo sits top right in the brand colours (cu dark maroon, RATED maroon
  #7A1E33, pale-blue #BAD2E8 dot). **Never recolour it** (a white version was rejected). A cream
  pill sits behind it so it reads over the photo.
- **No dynamic island / notch bar** on the phone frame. It covered the faces on celebrity guide covers and the owner asked for it removed.
- Hide Save / Saved / "Save the other N" / "View on map" / back / share buttons, so more cards fit.
- Show the cover, title, description and the first one or two cards. About 3 itinerary cards
  fit on screen.
- Itinerary connectors between cards are **solid maroon (#7A1E33)**, with bold walk times.
  A pale blue or deep blue line was tried and rejected.
- A list-style "text over a photo" image was **not** what they wanted. They want the app look.

## Data checklist (the owner has corrected each of these)

- **Names:** a place is called what people call it, matching the owner's list: "Leicester
  Square Christmas Market", not Google's "Christmas in Leicester Square". Themed guides use
  themed names ("Regent Street Christmas Lights"). Names are shared across the app, so say so.
- **Category tag:** `add-places.mjs` defaults to `restaurant`. Squares, streets and pop-up
  markets must be set to `market` or `outdoor`. Check every card's tag, none should be wrong
  or blank.
- **Description:** every place needs a one-line `comment` (shown on the venue card). Write your
  own words, themed to the guide, and don't leave it null or generic.
- **Photos must match the guide's theme.** For a Christmas guide every photo must be
  Christmassy (lights, stalls, tree), not a shop front, a street or another venue. Look at
  every photo (contact sheet from Google's first 10, or search a themed listing such as
  "Trafalgar Square Christmas Tree"), pick the best, upload with `uploadPhoto()` to Supabase
  Storage (never Vercel Blob) and update `experiences.photo_url`. Avoid branded shots and
  signs. If nothing festive exists, say so and ask for the owner's own photo rather than
  leaving a bad one quietly.
- **Dates:** put them in the guide place `note` (e.g. "2 Nov 2026 – 3 Jan 2027"). Don't guess
  dates the owner didn't give. Say which entries have none.
- **Cover:** use the strongest photo in the guide. Leave `curator` empty (no "by ..." line).
- **Order:** the owner's list order. Put the guide where the owner wants it in the guides row
  (`sort`).

## Reporting

Tell the owner plainly what is still weak (for example "Greenwich and Spitalfields have no
festive photo"), what you renamed, and anything you chose without being asked. Don't change
colours, names or layout they didn't ask about.
