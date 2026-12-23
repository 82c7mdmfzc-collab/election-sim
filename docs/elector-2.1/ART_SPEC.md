# Elector 2.1 artwork specification

Replace the pictures without touching code: every candidate picture is loaded through [`src/ui/cast.ts`](../../src/ui/cast.ts). Put a file with the same name in `public/assets/cast` and it appears everywhere.

**What is in the game now:** the existing portraits, cut out of their old posters and cropped. They work, but they were drawn for a different design, and they were not drawn as a set.

## What to make

| # | File | Size and format | Background | Where it appears |
|---|---|---|---|---|
| 1–10 | `public/assets/cast/{id}-bust.webp` | Draw at 1200×1500 PNG. Export 960×1200 WebP, quality 85, under 130 KB | Transparent | Candidate select, home, match-up, election night, results, store |
| 11–20 | `public/assets/cast/{id}-head.webp` | Draw at 512×512 PNG. Export 256×256 WebP, under 25 KB | Transparent | Race bar, rival lists, lobby, results table |
| 21 | App icon | 1024×1024 PNG, no transparency, no rounded corners | Opaque | App Store, Google Play, home screens |
| 22 | Google Play feature graphic | 1024×500 PNG or JPG, no transparency | Opaque | Play listing |
| 23 | Store screenshots, iPhone | 2868×1320 (6.9-inch, landscape), at least 5 | Opaque | App Store |
| 24 | Store screenshots, iPad | 2752×2064 (13-inch, landscape), at least 5 | Opaque | App Store |
| 25 | Link preview | 1200×630 PNG, under 300 KB | Opaque | Shared links. Made already by `scripts/e2/brand.mjs` |

`{id}` is one of: `tooley`, `trump`, `harris`, `lincoln`, `joe_biden`, `ronald_reagan`, `washington`, `starmer`, `farage`, `jfk`.

**The shape of the busts changes** from today's 1000×800 landscape cut-outs to 4:5 portrait. Every place that shows one anchors it to the bottom centre and scales by height, so both shapes work. Tested with 960×1200 stand-ins on every screen that shows one.

Store image sizes were correct to my knowledge when this was written. Check them in App Store Connect and Play Console before commissioning.

The in-game **share card** needs no artwork. It is drawn from the real result by `src/components/ShareCard.tsx`.

## Art direction for the ten candidates

**The idea:** ten caricatures from one good magazine, by one artist, in one week.

- **Line.** Confident ink contour, thick on the outside, thin inside. No cross-hatching.
- **Colour.** Flat gouache in three or four tones per area. No airbrushing, gloss, glow or paper texture.
- **Proportion.** Head about a fifth larger than life on ordinary shoulders. Exaggerate one feature, kindly.
- **Light.** One soft light from the upper left. No rim light.
- **Pose.** Each different, each readable as a silhouette. **No raised fists, podiums, flags, microphones, crowds or props.**
- **Expression.** What they are like to play against, not a campaign smile.
- **Tone.** Affectionate and fair to all ten. Nothing demeaning about age, body, race, sex or nationality. No real slogans, party logos, or quotes.
- **Avoid** the look of generated art: symmetrical faces, waxy skin, buttons that do not match, jewellery that melts into cloth, six-fingered hands. Crop above the hands.

### Composition

| | Bust, 1200×1500 | Head, 512×512 |
|---|---|---|
| Head | Top of hair 90–130 px from the top edge | Face fills 80% of the height |
| Eyes | On a line 520 px from the top, all ten the same | On a line 220 px from the top |
| Shoulders | Run off the bottom edge, never cut by the sides | Cut by a clean circle of 512 px |
| Keep clear | 60 px at both sides | 16 px all round |
| Must survive | Shown 150 px tall on a small phone | Shown 30 px wide in the race bar |

They stand on flat blue `#2F6BD8`, red `#D23B34`, green `#2C8C5A` or violet `#7A55C7`, depending on the match. **Avoid clothing in those four colours**, and check dark hair against all four.

### The shared prompt

Put this before each candidate's own paragraph. Generate all ten in one session with the same settings, and reject any that does not look like it came from the same hand.

> Editorial magazine caricature portrait, head and shoulders, three-quarter view. Confident black ink contour line, thicker outside and thinner inside, flat gouache shading in three or four tones, soft light from the upper left, head drawn about 20 percent larger than life, muted natural palette. Plain transparent background. Portrait 4:5, eyes on a line one third of the way down, shoulders running off the bottom edge. No text, no flags, no logos, no podium, no microphone, no hands, no raised arms, no border, no texture, no gradient, no glow.

### Each candidate

| ID | Character to play against | Paragraph to add |
|---|---|---|
| `tooley` | The cheerful all-rounder. The free first choice, so make him instantly likeable | *Bobby Tooley, an invented candidate: a man in his early thirties with swept-back blond hair and an open face, sleeves-rolled energy, open-necked cream shirt under a slate jacket, one eyebrow up and half a grin, turned slightly to the right, as if he has just had an idea.* |
| `trump` | Loud, immovable, wants the middle of the map | *Caricature of Donald Trump: sweeping blond hair as one sculpted shape, narrowed eyes, chin forward and lips pressed, broad dark navy suit filling the frame, long plain burgundy tie, square to the viewer.* |
| `harris` | Quick, prosecutorial, comfortable | *Caricature of Kamala Harris: shoulder-length dark brown hair with a soft wave, warm direct look and a knowing closed-mouth smile, charcoal blazer, pearl necklace, head tilted slightly, turned to the left.* |
| `lincoln` | Patient. Lets others finish talking, then wins | *Caricature of Abraham Lincoln: long lined face, deep-set kind eyes, chin beard without moustache, untidy dark hair, black frock coat and loosely tied bow tie, very tall and slightly stooped so he looks down at the viewer. No hat.* |
| `joe_biden` | Friendly, stubborn, hard to shift once dug in | *Caricature of Joe Biden: swept-back white hair, aviator sunglasses, broad easy grin, dark blue-grey suit with a pale tie, shoulders relaxed, turned to the right.* |
| `ronald_reagan` | Charming, and already two moves ahead | *Caricature of Ronald Reagan: glossy dark brown side-parted hair, crinkled eyes, crooked half-smile, brown suit with a folded white pocket square, chin tucked, looking up slightly from under his brow, turned to the left.* |
| `washington` | Unhurried. The richest person at the table | *Caricature of George Washington: powdered white hair tied back, long straight nose, firmly closed mouth, heavy-lidded level gaze, buff and dark blue-black coat with a high white collar, upright and square to the viewer.* |
| `starmer` | Reads the whole briefing. Efficient | *Caricature of Keir Starmer: neat grey quiff, black rectangular glasses, faintly raised brows, serious mouth, plain charcoal suit, white shirt, dark tie, turned to the right, as if waiting for you to finish.* |
| `farage` | Delighted to be causing trouble | *Caricature of Nigel Farage: wide open-mouthed laugh, creased eyes, thinning brown hair combed back, tweed-brown jacket with a mustard check, leaning in towards the viewer. No drink, no cigarette.* |
| `jfk` | Young, sure of himself, slightly amused | *Caricature of John F. Kennedy: thick chestnut side-swept hair, squared jaw, bright narrowed eyes, small asymmetrical smile, slim light-grey suit with a narrow dark tie, chin lifted, turned to the left.* |

For each **head**, crop the finished bust rather than generating a new picture, then thicken the contour slightly so it holds at 30 pixels.

## App icon

The mark is the E of the wordmark: three result bars of different lengths, **white, red, blue on charcoal**. The master is [`art/app-icon-1024.png`](art/app-icon-1024.png). Approved on 23 December 2026 and applied to the website, iOS, Android and desktop. Android uses its own transparent foreground, so round and squircle phones crop it cleanly, and a one-colour version for themed icons.

To change it, replace the files in `art/` and run:

```bash
scripts/apply-app-icon.sh
```

Do not run `tauri icon` alone: it skips the folder the phone builds copy from.

If you commission an alternative, use this:

> App icon, 1024 by 1024, flat vector. Three horizontal bars stacked and aligned left, forming a capital letter E: the top bar longest and off-white #F4F6F7, the middle bar shortest and red #D23B34, the bottom bar in between and blue #2F6BD8. Solid charcoal #16191D background. Generous clear space of 21 percent on every side. No gradient, no shadow, no bevel, no rounded corners, no text, no map, no star.

## Google Play feature graphic

Left third charcoal with the wordmark. Right two thirds the real game map from a close match, captured from the game, not redrawn. Keep 60 px clear at every edge, because Play crops it. Do not add award badges, prices or "No. 1".

> Not generated: compose from `public/assets/brand/og-image.png` at 1024×500, so the map shown is the map players get.

## Store screenshots

Real screens only, no phone frames, no invented reviews. One plain caption each, Archivo Bold on charcoal, above the picture.

| Order | Screen | Caption |
|---|---|---|
| 1 | The board in round 8 of a close match | Every state counts |
| 2 | A coalition open, its states lit | Build an economy. Break theirs |
| 3 | Candidate select | Ten candidates, ten ways to win |
| 4 | Election night, one close state | Then watch the count |
| 5 | Two players online | Plan in secret. Reveal together |

`node scripts/e2/shots.mjs <folder> board,coalitions,setup,night 956x440` captures them at the right shape.

## Pictures no longer used

These folders still ship but nothing loads them: `public/assets/victory`, `homepage`, `backgrounds`, and `board`. Together they are about 5 MB. One marketing page (`marketing/elector-july-washington-instagram.html`) still points at them. They are left in place for you to delete, or to keep as source material.

## Font

Archivo, variable, by Omnibus-Type. SIL Open Font License, included as `public/fonts/archivo-OFL.txt`. Free to use and embed in the apps.
