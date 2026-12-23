# Elector 2.0 art brief

Everything below is optional. Each slot already ships with finished interim art, so nothing looks missing. Replace a file
at the same path and size and it appears with no code change, except where noted.

## House style
Mid-century American campaign poster: woodcut or linocut linework, two or three flat inks on aged ivory paper, visible
halftone, warm single-source light. Confident and slightly absurd, never cruel. No gradients, gloss, glow or photo realism.

| Ink | Hex | Use |
|---|---|---|
| Room navy | `#0B1322` | Backgrounds |
| Poster navy | `#14284F` | Main dark ink |
| Ivory paper | `#EFE2C4` | Paper, faces, light |
| Vermilion | `#F0532D` | One accent. Reserved for action |
| Brass | `#D9A441` | Permanence and victory only |

Portraits are satirical illustrations. Keep all candidates equally dignified and equally exaggerated, with no party logos,
real slogans, or trademarked marks. Leave text out of the art; the game sets all type.

## Priority 1: worth commissioning first

| Asset | Path | Size | Format | Direction |
|---|---|---|---|---|
| Defeat posters ×10 | `public/assets/defeat/<candidate>.jpg` (new, needs a small code change) | 2048×1156 | JPG under 220 KB | The same hall as the victory poster an hour later: confetti on the floor, chairs stacked, candidate at a side door with coat over one arm. Dry, not humiliating. Quiet left third for text |
| Victory posters ×10, re-cut | `public/assets/victory/<candidate>.jpg` | 2048×1156 (now 1024×578) | JPG under 260 KB | Same compositions at twice the size; they look soft on iPad. **The ribbon must stay blank** and keep its curve: baseline from (180,244) through (1024,148) to (1868,244) |
| Map relief | `public/assets/board/map-relief.webp` | 3120×1830 (now 2080×1220) | WebP with alpha under 300 KB | Engraved terrain only: Rockies, Appalachians, Great Lakes shorelines. Dark hatching at 12–20% opacity on transparent. Must line up with the state outlines; take the template from `scripts/e2/build-map.mjs` |
| War room backdrop | `public/assets/backgrounds/war_room.webp` (new, one CSS line) | 2560×1600 | WebP under 250 KB | Dark 1960s campaign office at night seen past the map table: phones, blinds, one lamp upper left. Very low contrast, nothing readable. Centre 70% must stay almost flat navy |

## Priority 2

| Asset | Path | Size | Format | Direction |
|---|---|---|---|---|
| Ability scenes ×10 | `public/assets/abilities/<candidate>.webp` (new, needs a small code change) | 1200×800 | WebP with alpha under 120 KB | One object each, three inks, cut out: megaphone and stadium rake (Stadium Rally); pint on a bar (Saloon Bar Tour); a house under one roof (House United); boat among ice (Delaware Crossing); switchboard fully lit (Coalition Call); red box on a desk (Budget Review); brick rowhouse stoop (Scranton Stand); microphone at sunrise (Morning Broadcast); locomotive head on (Whistle-Stop Blitz); rocket clearing cloud (New Frontier) |
| Coalition emblems ×10, network emblems ×5 | `public/assets/groups/state/*.png`, `groups/national/*.png` | 512×512 (now about 341) | PNG with alpha under 40 KB | Single brass line weight in a circle. Must read at 32 px |
| Portraits ×10 | `public/assets/portraits/<candidate>.jpg` | 1024×1024 (now 512) | JPG under 160 KB | Existing art at higher resolution. Eyes on the upper third, 12% clear margin |
| Funds packs ×6 | `public/assets/coins/funds_*.png` | 768×768 (now 384) | PNG with alpha under 120 KB | Donation jar, shoebox, briefcase, filing drawer, vault, truck. Brass and ivory only |

## Priority 3: store and brand

| Asset | Size | Direction |
|---|---|---|
| App icon | 1024×1024, no alpha, no rounded corners | The slab **E** in ivory on navy with one vermilion state-shaped notch. Must read at 40 px |
| App Store screenshots | 2868×1320 and 2752×2064, five each | Use captures from `docs/elector-2/after` on poster paper. Captions: "Fifty states. One number: 270." / "Plan in secret." / "Stay up for election night." |
| Share image | 1200×630, `public/assets/brand/og-image.png` | Lincoln poster, wordmark left |

## Motion and sound

| Asset | Format | Direction |
|---|---|---|
| Ability stings ×10 | WAV 44.1 kHz mono, under 1.2 s, under 110 KB. **Not Ogg** (iOS cannot play it) | One recognisable sound each: crowd roar, glass clink, gavel, oar and water, phones ringing, lock snapping, brick thud, radio tuning, steam whistle, ignition. Abilities share one sound today |
| Election night music | MP3 or WAV, seamless 60–90 s loop | Low brass and snare, tension that never resolves; the win sting resolves it |
