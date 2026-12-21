# To-do

| # | Task | Status |
|---|------|--------|
| 1 | Plan quality testing | In progress — chain mode + cascade done, needs more QA |
| 2 | Invite only code | Not started |
| 3 | Discover tab — curated static picks | In progress |
| 4 | Push notifications before event reminder | Not started |
| 5 | Community and featured itineraries — Discover row of featured plans (influencers / top picks) to copy, plus "Show on my profile" so friends can see and copy your plans. Spec: `docs/specs/2026-11-23-shared-itineraries.md` | Not started — needs owner decisions in spec |
| 6 | Migrate account data from personal email to test email | Not started — sign up with new email, then run `scripts/copy-user-data.sql` in Supabase SQL Editor |
| 8 | Larger "Because you like" cards on Discover | Not started |
| 9 | Map spot list: match save preview card style | Not started |
| 11 | Audit what drives Discover content and the onboarding this-or-that game | Not started — trending = google_rating >= 4.2; "Because you like" = top category by count; swipe deck = rating >= 4.0 with photos; onboarding pairs test 5 taste axes |
| 14 | "Swipe together" in bucket lists — both members swipe the deck; places both swipe right become a Match on the list (new `shared_list_swipes` table + migration, Match badge, heart burst "It's a match") | Not started — proposed 2026-11-16 |
| 13 | Private admin login ledger — port `admin_user_logins` table + `api/track-login.mjs` + admin screen onto redesign (old version on `cosmetic` branch, commit baf1506). Do NOT run `migrations` SQL from that branch as-is — it wipes profile login data | Not started |
| 15 | iOS app — Capacitor wrapper + share extension so Instagram/TikTok screenshots can be shared straight into Curated. Launch Fri 26 Feb 2027. Spec: `docs/specs/2026-11-20-ios-app.md` (spike first: API base URL, CORS, Google sign-in + Sign in with Apple, share extension) | Not started — proposed 2026-11-20; Apple Developer enrolment pending |
| 16 | Sign in with Apple — switch it on in Supabase: dashboard → Authentication → Providers → Apple → enable, add `uk.getcurated.app` under Client IDs, leave secret key and Services ID empty (those are web-only). Then test Apple sign-in and email sign-in on a real phone from TestFlight | Not started — app code and App ID capability done (commit 5708c81, in TestFlight build 3); needs the owner's Supabase dashboard step. Until then the Apple button errors |
| 17 | Native Google sign-in in the iPhone app — Google blocks sign-in inside embedded web views (`disallowed_useragent`), so the button fails in the app. Recommended: `@capacitor/browser` 8.0.x + `@capacitor/app` 8, register a `curated://` URL scheme, add `curated://auth` to Supabase Redirect URLs, open Google in the system browser sheet and finish with `setSession`/`exchangeCodeForSession`. Until fixed, tell testers to use Apple or email; hide the Google button in the native build before App Review | Not started — paused by owner 2026-12-20 |
| 18 | Share extension (native Swift, App Group) so Instagram/TikTok screenshots and links can be shared into Curated — the headline iOS feature; prove it before the first external TestFlight beta. Details in item 15 and the spec | Built 2026-12-21 (extension target, App Group `group.uk.getcurated.app`, `curated://` scheme, `SharedInbox` plugin, web hook) — simulator-checked that the app imports a dropped item; NOT yet tested from a real TikTok/Photos share on a phone (needs TestFlight build 4). The auto-open-the-app step is best effort; if it doesn't open, the item imports next time Curated is opened |

## Done
- 2026-11-14 — Ran `security-hardening` (made re-runnable) and `plans-table` migrations in Supabase
- 2026-11-14 — People › Feed: friends' recent saves (bursts grouped), "you both saved" card with make-a-bucket-list-together, "N friends saved, you haven't" nudges; Discover Trending now uses real save counts (falls back to rating). Migration `2026-11-14_feed-popularity.sql` run in Supabase
- 2026-11-13 — Rotated Supabase keys to sb_publishable/sb_secret, disabled legacy JWT keys (leaked service_role key now dead); Vercel connected to GitHub (pushes to main auto-deploy)
- 2026-11-13 — Merged `redesign` into `main`; ported security extras (Claude model/token caps, URL checks in saved-tools, keys out of scripts, removed unused Netlify function)
- 2026-09-08 — Plans moved to Supabase, account details on Me page, FriendProfile redesign, bucket list fixes, save-to-list picker, background parsing, avatars bucket
