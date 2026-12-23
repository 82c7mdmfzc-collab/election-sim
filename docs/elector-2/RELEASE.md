# Releasing Elector 2.0

Nothing here has been done. The work is on the local branch `elector-2.0`: not pushed, deployed or uploaded.

> **Pushing or merging to `main` deploys by itself.** `deploy-db.yml` applies the SQL and `deploy-functions.yml` publishes
> the edge functions. Test on staging before you merge.

## 1. Backend, before any app update
Two files change: `supabase/lobbies.sql` and `supabase/functions/resolve-turn` (with its generated `_engine`).

1. Apply `lobbies.sql` to a **staging** database. It has never been run against a real Postgres. It adds one function
   (`list_public_lobbies_v2`) and updates `create_lobby`, `join_lobby_player` and `list_public_lobbies`. No table changes.
2. `npm run build:edge`, then deploy `resolve-turn` to staging.
3. Check on staging with one 1.2.1 client and two 2.0 clients:
   - 2.0 hosts, 2.0 joins: Rules 2.0, with a Quick/Full choice.
   - 1.2.1 cannot see a 2.0 room, and joining by code asks for an update.
   - 1.2.1 hosts: everyone plays the original rules.
   - A match already in progress finishes under the original rules.
4. Repeat on production, **SQL first, then the function, then the apps**. Old apps keep working throughout.

A 2.0 app on the old backend is safe: it plays online under the original rules.

**Economy effect:** online matches now record results and pay rewards. Before, they silently did not. Expect Funds
earned per active online player to rise. The server's existing reward limits apply.

**Undo:** redeploy the previous `resolve-turn` and `lobbies.sql` once no 2.0 matches are open. The older function would
continue a 2.0 match under the original rules.

## 2. On a real phone (not verified)
- [ ] Haptics on invest, commit, secure and election calls
- [ ] Sound levels, music loop, silent switch
- [ ] Apple and Google sign-in; account deletion
- [ ] Buy and restore Funds in the sandbox; prices show in local currency
- [ ] Rewarded ad, and that it is never shown unasked
- [ ] Push permission and a turn notification
- [ ] A whole campaign on a notched iPhone and an iPad (only the first round was played, in the iPhone simulator)
- [ ] Android: hardware back closes panels, dialogs and screens in order
- [ ] Update over 1.2.1 with a campaign in progress: it resumes and finishes under the original rules
- [ ] A long session on the oldest supported iPhone: heat, memory and map smoothness
- [ ] Two phones online: background one mid-turn, then return

## 3. With people (not verified)
- [ ] Time five newcomers and five regulars playing Quick. Target 5–8 minutes
- [ ] Watch three newcomers' first campaign. First investment within a minute, unprompted
- [ ] Ask what a hatched state, a brass stamp and a collision mean

## 4. Store release
- [ ] Decide the version number (still 1.2.1 here) and raise the build number above the last upload
- [ ] New screenshots; the current ones show the old game
- [ ] Update the store description: Election Day, Quick campaigns, signature moves
- [ ] Tell existing players that solo mastery bonuses are smaller; levels are unchanged
- [ ] Phased release, watching crash rate, match completion and online stalls for 48 hours
- [ ] Do not raise the forced-update minimum until 2.0 has been live a week

## Known limitations
- Career history, medals and records live on the device and do not sync between devices.
- Balance targets that were missed are listed in [BALANCE.md](BALANCE.md).
- Abilities share one sound.
- About 3.4 MB of images appear unused (`public/assets/homepage`, `brand/icon-1024.png`, three files in `backgrounds`).
  They were left in place.
