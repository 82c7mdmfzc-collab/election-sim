# Releasing Elector 2.1

Released on 23 December 2026: backend, website and iOS (2.1, build 9, sent to App Review). Google Play, and everything unticked below, are still to do.

> **Merging to `main` deploys everything at once.** The site, `deploy-db.yml` (SQL) and `deploy-functions.yml` all start together, in no fixed order. 2.1 needs an order, so follow the steps below before you merge.

## 1. Backend

1. Run everything on **staging** first. The SQL passed 26 checks in a local in-memory Postgres (`scripts/e2/sql.mjs`), including an upgrade with a room open. Row policies, Realtime and the real function host have not been tested.
2. `npm run build:edge`, then deploy `resolve-turn`. It works with the old and the new database.
3. Apply `supabase/lobbies.sql`. It adds the private table `lobby_plans`, `list_public_lobbies_v3` and `online_rules_version`, and updates the lobby functions. **Do not apply it before step 2:** the old function would not find players' plans.
4. Then the website and the apps.

**The switch.** `online_rules_version()` returns 3, which starts new rooms on Rules 3. Players on older apps cannot see or join those rooms and are asked to update. To avoid that while the apps roll out, make it return `2`, and change it to `3` once most players have updated. No client release is needed.

**Check on staging:** two 2.1 clients (Quick and Standard, one reconnect, one reload in the final round); a 2.0 client hosting for a 2.1 client; a 2.0 client trying to join a 2.1 room by code; a match already in progress during the upgrade.

**Undo:** make `online_rules_version()` return `2`, and wait for open Rules 3 matches to end before putting the older function back.

## 2. On real phones (nothing here is verified)

- [ ] A whole Quick and Standard campaign on a small iPhone, a notched iPhone and an iPad
- [ ] Small states and the +1 button with a thumb, one-handed
- [ ] The light map outdoors and at low brightness
- [ ] Haptics, sound levels, music, silent switch
- [ ] Apple and Google sign-in, account deletion
- [ ] Buy and restore in the sandbox. Rewarded ad and its reward
- [ ] Push notification for a turn
- [ ] Update over the released app with a campaign in progress: it resumes under its old rules
- [ ] Android: back button closes panels in order
- [ ] A long session on the oldest supported iPhone: heat, memory, smoothness
- [ ] Two phones online, one sent to the background mid-turn

## 3. With people

Five people who have not seen 2.1, one phone each. Say only: "Win the election." Do not help.

1. Time the first investment. Target: under a minute.
2. After round 3 ask: "What does pale mean? Solid? A lock?"
3. After their first coalition ask: "Where can you spend that money? What happens if you lose it?"
4. When the 50% notice appears ask: "What happens next?"
5. After the count ask: "What decided it?" Then: "Play again?" and note whether they reach for the button first.
6. Record minutes for Quick (target 5–8) and Standard (target 15–25), and who won.

Hold the release if two of five cannot answer 2 or 3, or if nobody beats Easy by their second game.

## 4. Stores

- [x] Version 2.1, iOS build 9. Raise the Android build number when building it
- [x] New app icon approved and applied to every app ([master](art/app-icon-1024.png)). Upload the same file as the Play listing icon at 512×512
- [x] New App Store screenshots and description (made with `scripts/e2/shots.mjs`)
- [ ] New Google Play screenshots and description
- [ ] Have someone review the use of real politicians for each store and country
- [ ] Phased release. Watch crashes, finished matches and stalled online rooms for 48 hours
- [ ] Do not raise the forced-update minimum until 2.1 has been live a week

## Known limitations

- The portraits are the old artwork, cropped. The ten new ones are specified, not drawn.
- Missed balance targets are listed in [BALANCE.md](BALANCE.md).
- Career history, medals and records stay on the device and do not sync.
- At 568×320 a few neighbouring state labels nearly touch. All 51 places can still be tapped.
- About 5 MB of old pictures ship unused.
