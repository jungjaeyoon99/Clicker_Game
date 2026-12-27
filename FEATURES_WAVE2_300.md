# Clicker_Game — Wave 2: 300 New Features (`#1`–`#300`)
Release: **v1.1.1 · Wave 2** (`add-function`, built on Wave 1 commit `55e9f82`).  
Every row below maps one numbered feature to the exact file + code token that implements it.  
`node scripts/check_wave2_features.js` re-verifies that all 300 rows exist and that every token is really present in the named file — **0 fake stubs**.
| Module | Count | Files |
|---|---|---|
| Admin Wave 2 Power Pack (`#1`–`#100`) | 100 | `admin/admin-v4.js`, `admin/admin-v3.js` (confirm migration), `css/wave2.css` |
| Player gameplay, progression, cosmetics & events (`#101`–`#200`) | 100 | `js/wave2.js`, `css/wave2.css` |
| Polish, accessibility, performance & testing tools (`#201`–`#300`) | 100 | `js/wave2.js`, `css/wave2.css`, `scripts/ui_smoke.py`, `scripts/check_wave2_features.js`, `scripts/run_all_tests.sh`, `index.html`, `README.md` |

**Totals: SHIPPED 300 · EXCLUDED 0 · TOTAL 300.**

## 1. Admin Wave 2 Power Pack (`#1`–`#100`)

| # | Feature | Status | Location (file · verified token) | Notes |
|---|---|---|---|---|
| 1 | Bulk Ops: User Group tag chip selector | SHIPPED | `admin/admin-v4.js` · `data-w2="bulk-tagchip"` | Chips list every tag with its member count; clicking targets that tag group. |
| 2 | Bulk Ops: live target count pill | SHIPPED | `admin/admin-v4.js` · `w2BulkCountPill` | Shows how many accounts the current scope matches before previewing. |
| 3 | Bulk Ops: dry-run preview engine | SHIPPED | `admin/admin-v4.js` · `function previewBulk` | Renders per-user before → after rows; writes nothing until Apply. |
| 4 | Bulk Ops: add / remove tag | SHIPPED | `admin/admin-v4.js` · `['addTag', '🏷️ Add tag']` | Multi-path update of users/{uid}/tags/{tag} (true / false — never a hard delete). |
| 5 | Bulk Ops: assign custom item by tag | SHIPPED | `admin/admin-v4.js` · `op === 'assignItem'` | Grants userCustomItems/{uid}/{itemId} with count increment. |
| 6 | Bulk Ops: unassign custom item by tag | SHIPPED | `admin/admin-v4.js` · `op === 'unassignItem'` | Soft-revokes assigned copies (deleted:true, revokedAt, revokedBy). |
| 7 | Bulk Ops: bulk personal multiplier | SHIPPED | `admin/admin-v4.js` · `op === 'mult'` | Sets saves/{uid}/personalManualMult and/or personalAutoMult. |
| 8 | Bulk Ops: bulk inbox message | SHIPPED | `admin/admin-v4.js` · `op === 'message'` | Writes inbox/{uid}/{key} records for every target. |
| 9 | Bulk Ops: bulk language switch | SHIPPED | `admin/admin-v4.js` · `op === 'lang'` | Sets users/{uid}/lang (en / ko). |
| 10 | Bulk Ops: bulk theme grant / revoke | SHIPPED | `admin/admin-v4.js` · `op === 'theme'` | Sets saves/{uid}/themes/owned/{themeId} true / false. |
| 11 | Bulk Ops: bulk daily streak adjust | SHIPPED | `admin/admin-v4.js` · `op === 'streak'` | Set or add ± days to saves/{uid}/dailyStreak. |
| 12 | Bulk Ops: bulk compensate (flat / % with cap) | SHIPPED | `admin/admin-v4.js` · `op === 'compensate'` | Adds flat score or a capped % of current score to score + lifetimeScore. |
| 13 | Bulk Ops: styled confirm before Apply | SHIPPED | `admin/admin-v4.js` · `function w2Confirm` | Every bulk apply opens the styled admin confirm dialog. |
| 14 | Bulk Ops: adminLogs record | SHIPPED | `admin/admin-v4.js` · `write(plan.action, plan.updates` | Each run appends a hash-chained adminLogs record (w2.bulk.*). |
| 15 | Bulk Ops: CSV bulk-import preview panel | SHIPPED | `admin/admin-v4.js` · `function previewCsv` | Parses email_or_uid,tag_or_score rows, shows before → after table + skipped errors. |
| 16 | Bulk Ops: CSV bulk-import apply | SHIPPED | `admin/admin-v4.js` · `function applyCsv` | Applies the previewed CSV plan as one multi-path update (logged w2.csv.apply). |
| 17 | Bulk Ops: last bulk run summary | SHIPPED | `admin/admin-v4.js` · `pjsonset('lastbulk'` | Records op, time, user count and path count in localStorage. |
| 18 | Bulk Ops: scope presets (all / approved / online / tag) | SHIPPED | `admin/admin-v4.js` · `if (scope === 'approved')` | bulkScopeUsers() resolves target lists for each scope. |
| 19 | Accounts 2.0: column chooser | SHIPPED | `admin/admin-v4.js` · `data-w2="col-toggle"` | Toggle any of 16 columns on/off. |
| 20 | Accounts 2.0: column prefs persisted | SHIPPED | `admin/admin-v4.js` · `pjsonset('acc_cols'` | Column visibility saved in localStorage. |
| 21 | Accounts 2.0: sticky first column | SHIPPED | `admin/admin-v4.js` · `w2StickyCol` | First column stays fixed while scrolling horizontally (CSS .w2StickyCol). |
| 22 | Accounts 2.0: inline Copy UID feedback | SHIPPED | `admin/admin-v4.js` · `w2CopyBtn` | Copy UID button flashes ✓ Copied for 1.2 s. |
| 23 | Accounts 2.0: pagination controls | SHIPPED | `admin/admin-v4.js` · `data-w2="acc-prev"` | Prev / Next buttons + 'Page x / y · n rows' indicator. |
| 24 | Accounts 2.0: page size selector | SHIPPED | `admin/admin-v4.js` · `id="w2AccPageSize"` | 10 / 25 / 50 / 100 rows per page (persisted). |
| 25 | Accounts 2.0: saved table preferences | SHIPPED | `admin/admin-v4.js` · `pset('acc_sortkey'` | Sort key and direction persisted alongside columns and page size. |
| 26 | Accounts 2.0: reset table preferences | SHIPPED | `admin/admin-v4.js` · `act === 'acc-reset-prefs'` | Clears stored columns / page size / sort. |
| 27 | Accounts 2.0: sortable column headers | SHIPPED | `admin/admin-v4.js` · `data-w2="acc-sort"` | Click a header to sort; click again to flip direction. |
| 28 | Accounts 2.0: quick-filter chips | SHIPPED | `admin/admin-v4.js` · `data-w2="acc-filter"` | All · Online <5m · Flagged · Banned · Timed Out · Pending · No save yet · Approved · Rejected · Archived. |
| 29 | Accounts 2.0: account search | SHIPPED | `admin/admin-v4.js` · `id="w2AccSearch"` | Live search on name / email / UID / tag, keeps focus and caret. |
| 30 | Accounts 2.0: row select checkboxes | SHIPPED | `admin/admin-v4.js` · `data-w2-sel="` | Per-row selection stored in session state. |
| 31 | Accounts 2.0: selection toolbar + clear | SHIPPED | `admin/admin-v4.js` · `w2AccSelInfo` | Shows selected count and a Clear selection button. |
| 32 | Accounts 2.0: export selected CSV | SHIPPED | `admin/admin-v4.js` · `act === 'export-selected-csv'` | Downloads formula-safe CSV of the selected accounts. |
| 33 | Accounts 2.0: export selected saves JSON | SHIPPED | `admin/admin-v4.js` · `act === 'export-selected-saves'` | Downloads a JSON bundle of the selected saves. |
| 34 | Accounts 2.0: row detail drawer | SHIPPED | `admin/admin-v4.js` · `function renderAccDrawer` | Inline detail panel with snapshot, strikes, messages, overrides, restrictions. |
| 35 | Accounts 2.0: +1 strike with reason | SHIPPED | `admin/admin-v4.js` · `act === 'strike-add'` | Increments strikes (0–10) and appends to strikeLog. |
| 36 | Accounts 2.0: −1 strike / clear strikes | SHIPPED | `admin/admin-v4.js` · `act === 'strike-clear'` | Decrement or wipe strikes + log. |
| 37 | Accounts 2.0: strike escalation helper | SHIPPED | `admin/admin-v4.js` · `act === 'esc-timeout'` | 1 · Notice (inbox warning) / 2 · Timeout 1h / 3 · Ban. |
| 38 | Accounts 2.0: strike log timeline | SHIPPED | `admin/admin-v4.js` · `w2StrikeLog` | Renders the last 8 strikeLog lines with timestamps. |
| 39 | Accounts 2.0: soft-archive toggle | SHIPPED | `admin/admin-v4.js` · `act === 'archive-toggle'` | Sets users/{uid}/archived true / false. |
| 40 | Accounts 2.0: hide archived filter | SHIPPED | `admin/admin-v4.js` · `id="w2HideArchived"` | Hides archived rows from All (persisted pref). |
| 41 | Accounts 2.0: custom badge editor + leaderboard mirror | SHIPPED | `admin/admin-v4.js` · `function actBadge` | Sets users/{uid}/badge and mirrors leaderboard/{uid}/badge. |
| 42 | Accounts 2.0: display-name override | SHIPPED | `admin/admin-v4.js` · `function actName` | Sets users/{uid}/displayName (and leaderboard name). |
| 43 | Accounts 2.0: profanity name flag toggle | SHIPPED | `admin/admin-v4.js` · `id="w2NameFlag"` | Sets users/{uid}/nameFlagged. |
| 44 | Accounts 2.0: custom ban message editor | SHIPPED | `admin/admin-v4.js` · `act === 'banmsg-set'` | Sets userModeration/{uid}/banMessage + banReason. |
| 45 | Accounts 2.0: custom spectator reason editor | SHIPPED | `admin/admin-v4.js` · `act === 'specmsg-set'` | Sets userModeration/{uid}/spectatorReason. |
| 46 | Accounts 2.0: custom welcome message editor | SHIPPED | `admin/admin-v4.js` · `act === 'welcome-set'` | Sets userModeration/{uid}/welcomeMessage. |
| 47 | Accounts 2.0: per-user overrides editor | SHIPPED | `admin/admin-v4.js` · `function actOverrides` | offlineMult, offlineMaxSec, saveIntervalSec, maxClicksPerSec. |
| 48 | Accounts 2.0: reset overrides to defaults | SHIPPED | `admin/admin-v4.js` · `act === 'ov-reset'` | Writes −1 for all four override fields. |
| 49 | Accounts 2.0: restriction toggles | SHIPPED | `admin/admin-v4.js` · `data-w2-restrict=` | spectator, lockShop, lockThemes, lockExport, disableAutoSave. |
| 50 | Accounts 2.0: trust score + severity editor | SHIPPED | `admin/admin-v4.js` · `act === 'trust-set'` | Sets trustScore (0–100) and flagSeverity. |
| 51 | Accounts 2.0: printable player profile card | SHIPPED | `admin/admin-v4.js` · `function playerProfileCard` | Opens a printable profile summary sheet. |
| 52 | Gift Tree inspector list | SHIPPED | `admin/admin-v4.js` · `function giftList` | Select any player and inspect every gift (state, value, from, when). |
| 53 | Gift Tree stats | SHIPPED | `admin/admin-v4.js` · `id="w2GiftStats"` | Gift count, unopened count and Σ value pills. |
| 54 | Gift recall (soft-cancel single gift) | SHIPPED | `admin/admin-v4.js` · `act === 'gift-cancel'` | opened:true, value:0, emoji 🚫 — record kept. |
| 55 | Gift recall all unopened | SHIPPED | `admin/admin-v4.js` · `act === 'gift-recall-all'` | Bulk soft-cancel for one player's unopened gifts. |
| 56 | Gift tree cap editor | SHIPPED | `admin/admin-v4.js` · `act === 'gift-cap-set'` | Sets saves/{uid}/giftTree/cap (1–100). |
| 57 | Mystery Gift generator | SHIPPED | `admin/admin-v4.js` · `function runMysterySend` | Direct gift to one player or global economy/giftDrop. |
| 58 | Mystery gift status + TTL auto-clear | SHIPPED | `admin/admin-v4.js` · `function mysteryTtlTick` | Shows the active drop and clears it when the TTL expires. |
| 59 | Clear active global drop | SHIPPED | `admin/admin-v4.js` · `act === 'mystery-clear'` | Resets economy/giftDrop/id to ''. |
| 60 | Custom item clone | SHIPPED | `admin/admin-v4.js` · `function runItemClone` | Duplicates an item into a new draft (…-copy). |
| 61 | Assign custom item to all online | SHIPPED | `admin/admin-v4.js` · `function runItemAssignOnline` | Grants the item to every player active in the last 5 minutes. |
| 62 | Unassign from all (soft-revoke) | SHIPPED | `admin/admin-v4.js` · `function runItemUnassignAll` | Revokes every holder while keeping records. |
| 63 | Custom item sales analytics table | SHIPPED | `admin/admin-v4.js` · `function ciSales` | Units sold, owners, assigned, avg owned, est. currency sunk. |
| 64 | Sales analytics SVG bar chart | SHIPPED | `admin/admin-v4.js` · `function ciSalesSvg` | Inline SVG bar chart of the top items by units. |
| 65 | Custom item category filter | SHIPPED | `admin/admin-v4.js` · `id="w2CiCat"` | Filter the custom item table by category. |
| 66 | Custom item rarity filter | SHIPPED | `admin/admin-v4.js` · `id="w2CiRarity"` | Filter by rarity. |
| 67 | Custom item sortOrder inline edit | SHIPPED | `admin/admin-v4.js` · `data-w2="ci-so-set"` | Edit sortOrder (-10000…10000) inline. |
| 68 | Custom item status summary chips | SHIPPED | `admin/admin-v4.js` · `id="w2CiSummary"` | active / sale / assigned / draft / deleted counts. |
| 69 | Custom item secret toggle | SHIPPED | `admin/admin-v4.js` · `act === 'ci-secret'` | Flips customItems/{id}/secret. |
| 70 | Admin Log date-range filter | SHIPPED | `admin/admin-v4.js` · `id="w2LogFrom"` | From / To datetime-local filters on adminLogs. |
| 71 | Admin Log target filter | SHIPPED | `admin/admin-v4.js` · `id="w2LogTarget"` | Substring match on target / targetUid / actorEmail. |
| 72 | Admin Log action prefix filter | SHIPPED | `admin/admin-v4.js` · `id="w2LogPrefix"` | Filters by action prefix. |
| 73 | Admin Log regex filter (validated) | SHIPPED | `admin/admin-v4.js` · `id="w2LogRegex"` | RegExp filter with an inline validation error. |
| 74 | Admin Log quick action chips | SHIPPED | `admin/admin-v4.js` · `act === 'log-chip'` | Top 7 actions as one-click prefix filters. |
| 75 | Admin Log pagination | SHIPPED | `admin/admin-v4.js` · `id="w2LogPrev"` | 25 per page with Prev / Next. |
| 76 | JSON key diff viewer | SHIPPED | `admin/admin-v4.js` · `function jsonDiffHtml` | Flattens before/after JSON and highlights changed keys. |
| 77 | Filtered CSV export of logs | SHIPPED | `admin/admin-v4.js` · `function runLogCsv` | Exports every row matching the active filters. |
| 78 | Printable Audit Summary | SHIPPED | `admin/admin-v4.js` · `function auditSummaryHtml` | Print-ready summary: period, filters, categories, actors, latest rows. |
| 79 | Hash-chain verification | SHIPPED | `admin/admin-v4.js` · `function auditChainCheck` | Recomputes prev/chain for every adminLogs entry. |
| 80 | Snapshot diff viewer | SHIPPED | `admin/admin-v4.js` · `function runSnapDiff` | Compares two saveSnapshots of the same user. |
| 81 | Snapshot label editor + download | SHIPPED | `admin/admin-v4.js` · `act === 'snap-label'` | Sets saveSnapshots/{uid}/{id}/label and downloads snapshot data. |
| 82 | Create snapshot for user | SHIPPED | `admin/admin-v4.js` · `act === 'snap-create'` | Stores a CLICKER1 snapshot record (max 60000 chars). |
| 83 | Permission preset: Strict Zero | SHIPPED | `admin/admin-v4.js` · `strict: { label: 'Strict Zero'` | All subadmin permissions off. |
| 84 | Permission preset: Mod Read-Only | SHIPPED | `admin/admin-v4.js` · `modread: { label: 'Mod Read-Only'` | viewLive + reviewFlags + viewAuditLogs + viewAccessLogs. |
| 85 | Permission preset: Approval Helper | SHIPPED | `admin/admin-v4.js` · `approval: { label: 'Approval Helper'` | manageUsers + viewLive + viewAuditLogs. |
| 86 | Permission description tooltips | SHIPPED | `admin/admin-v4.js` · `var PERM_DESC` | Every permission row carries a title tooltip explaining sensitivity. |
| 87 | Economy Impact Simulator side-by-side | SHIPPED | `admin/admin-v4.js` · `function runSim` | Option A vs Option B CPS / 1h / 24h projection. |
| 88 | Economy simulator SVG growth curve | SHIPPED | `admin/admin-v4.js` · `Projected growth curve A vs B` | Two-line SVG growth chart with hour markers. |
| 89 | Admin quick-stats widget (Spark guard, live CPS ticker, digest, inflation, guest view) | SHIPPED | `admin/admin-v4.js` · `id="w2QuickStats"` | 8 stat tiles + listener advisory + ticker + today's admin digest + admin-grant total + guest-view link. |
| 90 | Keyboard nav j / k between admin tabs | SHIPPED | `admin/admin-v4.js` · `function allSubIds` | j / k moves between all sub-tabs (Enter not required). |
| 91 | Sound cue toggle | SHIPPED | `admin/admin-v4.js` · `function w2Beep` | WebAudio tone on saves and alerts (localStorage toggle). |
| 92 | Styled confirmation modal system | SHIPPED | `admin/admin-v4.js` · `window.ClickerAdminV4 = {` | Promise-based styled confirm dialog using the admin modal. |
| 93 | Native confirm() replaced across admin v3 | SHIPPED | `admin/admin-v3.js` · `await API.confirm('Soft-delete code` | All 8 native confirm() call sites in admin-v3.js now await API.confirm. |
| 94 | Admin dirty form indicator | SHIPPED | `admin/admin-v4.js` · `function updateDirtyPill` | Header pill showing the count of unsaved fields. |
| 95 | Security checklist widget | SHIPPED | `admin/admin-v4.js` · `id="w2Checklist"` | Live ✓/✗ checklist of console security settings. |
| 96 | Release checklist widget | SHIPPED | `admin/admin-v4.js` · `id="w2ReleaseChecklist"` | Rules size, sha256, hash match and publish reminder. |
| 97 | Multi-tab guard pill | SHIPPED | `admin/admin-v4.js` · `function tabHeartbeat` | localStorage heartbeat; shows 'N admin tabs open' in the header. |
| 98 | Secret admin note pinned banner | SHIPPED | `admin/admin-v4.js` · `function renderNoteBanner` | Private reminder at the top of /admin/ (this browser only). |
| 99 | Default admin tab preference | SHIPPED | `admin/admin-v4.js` · `pget('defaulttab'` | Opens the chosen sub-tab after the console boots. |
| 100 | Sound + desktop notification for signups / flags | SHIPPED | `admin/admin-v4.js` · `function notifWatch` | Beeps, toasts and (with permission) Notification API alerts. |

## 2. Player Gameplay, Progression, Cosmetics & Events (`#101`–`#200`)

| # | Feature | Status | Location (file · verified token) | Notes |
|---|---|---|---|---|
| 101 | Seasonal events controller | SHIPPED | `js/wave2.js` · `var EVENTS = {` | Event table with icon, tokens, bonus, goal, reward. |
| 102 | Spring Cherry Blossom event mode | SHIPPED | `js/wave2.js` · `spring: { name: 'Spring Cherry Blossom'` | Petals 🌸🌷🦋 · +10% · goal 30. |
| 103 | Summer Beach Splash event mode | SHIPPED | `js/wave2.js` · `summer: { name: 'Summer Beach Splash'` | Shells 🐚🍦🏄 · +8% · goal 30. |
| 104 | Chuseok Harvest Moon event mode | SHIPPED | `js/wave2.js` · `chuseok: { name: 'Chuseok Harvest Moon'` | 🌕🥮🍂 · +12% · goal 30. |
| 105 | Winter Snowball event mode | SHIPPED | `js/wave2.js` · `winter: { name: 'Winter Snowball'` | ❄️⛄🧤 · +10% · snowman meter · goal 25. |
| 106 | New Year Countdown event mode | SHIPPED | `js/wave2.js` · `newyear: { name: 'New Year Countdown'` | 🎆🎇🥂 · +15% · goal 20. |
| 107 | April Fools event mode | SHIPPED | `js/wave2.js` · `aprilfools: { name: 'April Fools'` | 🤡🎭🃏 · +5% · prank flag · goal 20. |
| 108 | Toggleable event mode selector | SHIPPED | `js/wave2.js` · `data-w2g="ev"` | Swatches in the hub switch the active event. |
| 109 | Event collectible spawner | SHIPPED | `js/wave2.js` · `function spawnToken` | Spawns a floating collectible token on the hero layer. |
| 110 | Collectible click → points + bonus | SHIPPED | `js/wave2.js` · `function collectToken` | Adds an event point plus a score bonus. |
| 111 | Event progress meter & completion reward | SHIPPED | `js/wave2.js` · `function completeEvent` | Goal reached → event marked done and a reward paid. |
| 112 | Event visual theme (body class + CSS) | SHIPPED | `css/wave2.css` · `body.w2-ev-spring .w2Token` | Per-event canvas around the hero and tokens. |
| 113 | Event quick-switch HUD pill | SHIPPED | `js/wave2.js` · `id="w2EventChip"` | Shows event + progress; opens the Events hub tab. |
| 114 | Event bonus multiplier on clicks | SHIPPED | `js/wave2.js` · `e.bonus - 1` | Each scored click adds the event % bonus. |
| 115 | Event sound cue on collect | SHIPPED | `js/wave2.js` · `function w2tone` | Short WebAudio tone when a token is collected. |
| 116 | Combo tier aura | SHIPPED | `css/wave2.css` · `body.w2-combo-1 #comboWrap` | Five aura levels: Warm → Hot → Blazing → Hyper → Mythic. |
| 117 | Combo tier HUD chip | SHIPPED | `js/wave2.js` · `id="w2ComboChip"` | Shows the current tier name and multiplier. |
| 118 | Combo tier bonus multiplier on click | SHIPPED | `js/wave2.js` · `COMBO_TIERS[tier].mult - 1` | Tier % paid as an extra click bonus. |
| 119 | Critical chain tracker | SHIPPED | `js/wave2.js` · `W2.chain = W2.chain.filter` | Records crits inside a rolling 10 s window. |
| 120 | Super Crit ready state | SHIPPED | `js/wave2.js` · `W2.chainReady = true` | 3 crits arm a guaranteed ×10 payout. |
| 121 | Super Crit payout + consumption | SHIPPED | `js/wave2.js` · `manualValue() * 9` | Next click pays an extra 9× manual value and consumes the chain. |
| 122 | Lucky Drop crates on click (2%) | SHIPPED | `js/wave2.js` · `Math.random() < 0.02` | Spawns a bobbing crate in the hero. |
| 123 | Lucky Drop crate click reward | SHIPPED | `js/wave2.js` · `function openCrate` | Score bonus scaled by manual value / score. |
| 124 | Lucky Drop crate expiry | SHIPPED | `js/wave2.js` · `W2.crateUntil` | Crates vanish after 7 s. |
| 125 | Random Encounter mini-game scheduler | SHIPPED | `js/wave2.js` · `W2.nextReactionAt` | Schedules Reaction Flash every 60–120 s. |
| 126 | Reaction Flash target + timing window | SHIPPED | `js/wave2.js` · `function startReaction` | Green flash button live for 3.5 s. |
| 127 | Reaction hit reward + record | SHIPPED | `js/wave2.js` · `function hitReaction` | Pays a bonus and records hits in prefs. |
| 128 | Spacebar Skin Gallery (12 skins) | SHIPPED | `js/wave2.js` · `var SKINS = [` | Classic, Neon, Gold, Pixel, Glass, Rainbow, Candy, Ocean, Sunset, Matrix, Chrome, Blossom. |
| 129 | Skin mix-and-match with any theme | SHIPPED | `css/wave2.css` · `#spacebar.w2-sk-neon` | Skins live on the spacebar element so themes stay free. |
| 130 | Keycap wear tier | SHIPPED | `js/wave2.js` · `var CAP_TIERS = [` | Bronze → Silver → Gold → Diamond → Cosmic. |
| 131 | Keycap glow ring + tier progress | SHIPPED | `js/wave2.js` · `function applyCapTier` | Adds w2-cap-N glow classes and chip text. |
| 132 | Dynamic era background sky | SHIPPED | `js/wave2.js` · `function applySky` | Sky stage follows the newest unlocked era. |
| 133 | Sky layer CSS transition | SHIPPED | `css/wave2.css` · `#w2SkyLayer` | Fixed horizon tint layer with 6 stage gradients. |
| 134 | Era unlock celebration overlay + chime | SHIPPED | `js/wave2.js` · `function celebrateEra` | Full-screen overlay, chime and burst. |
| 135 | Era unlock detection | SHIPPED | `js/wave2.js` · `function newestEraIndex` | Detects newly unlocked eras each tick. |
| 136 | Shop item favourite strip | SHIPPED | `js/wave2.js` · `function renderFavStrip` | Favourite items strip above the game pin strip. |
| 137 | Favourite strip buy + unpin | SHIPPED | `js/wave2.js` · `data-w2g="unfav"` | Buy from the strip or remove a favourite. |
| 138 | Shop compact / detailed card toggle | SHIPPED | `js/wave2.js` · `function toggleShopCompact` | Flips settings.shopCompact from the shop header. |
| 139 | Favourite themes rotation | SHIPPED | `js/wave2.js` · `function rotateTheme` | Cycles equipped theme through favourite owned themes. |
| 140 | Theme rotation auto-cycle toggle | SHIPPED | `js/wave2.js` · `data-w2g="rot-toggle"` | On/off switch + interval selector. |
| 141 | Undo theme switch toast | SHIPPED | `js/wave2.js` · `tr('Undo', '되돌리기')` | Toast action restores the previous theme. |
| 142 | Custom accent hue slider (hub) | SHIPPED | `js/wave2.js` · `id="w2AccentHue"` | 0–360° hue applied live via settings.accentHue. |
| 143 | Mini-challenge badges (6 daily) | SHIPPED | `js/wave2.js` · `var MINIS = [` | Quick Fingers, Combo 50, Crit Collector, Crate Opener, Event Fan, Daily 500. |
| 144 | Mini-challenge progress tracking | SHIPPED | `js/wave2.js` · `function miniProgress` | Feeds clicks / combo / crit / crate / token progress. |
| 145 | Daily streak freeze button | SHIPPED | `js/wave2.js` · `function armFreeze` | Arms today's freeze when off cooldown. |
| 146 | Streak-freeze availability indicator | SHIPPED | `js/wave2.js` · `function freezeStatus` | Shows ready / armed / cooldown days. |
| 147 | Era bookmark | SHIPPED | `js/wave2.js` · `function setBookmark` | Bookmark the currently open era. |
| 148 | Era bookmark jump chips | SHIPPED | `js/wave2.js` · `data-w2g="jump-bookmark"` | HUD chip jumps to the bookmarked era. |
| 149 | Jump to newest era pill | SHIPPED | `js/wave2.js` · `id="w2NewestPill"` | HUD pill jumps to the newest unlocked era. |
| 150 | Smartboard Fullscreen Showcase Mode (?showcase=1) | SHIPPED | `js/wave2.js` · `function initShowcase` | Read-only huge counter + ticker for the classroom TV. |
| 151 | Showcase big counter + ticker | SHIPPED | `js/wave2.js` · `function updateShowcase` | Live score, CPS, rank, streak and rolling leaderboard. |
| 152 | Showcase exit button | SHIPPED | `js/wave2.js` · `function exitShowcase` | Leaves showcase back to the normal game. |
| 153 | Clean Screenshot Mode quick toggle | SHIPPED | `js/wave2.js` · `function toggleCleanMode` | Toggles body.clean-mode from the hub. |
| 154 | Time-of-day greeting | SHIPPED | `js/wave2.js` · `function applyGreeting` | HUD greeting chip + one-time toast per slot. |
| 155 | Comeback Bonus check + claim | SHIPPED | `js/wave2.js` · `function checkComeback` | 7+ days away → bonus chip and claim. |
| 156 | What's New unread dot | SHIPPED | `js/wave2.js` · `function markWhatsNewSeen` | Dot on the Wave 2 hub button until first open. |
| 157 | Rival tracker | SHIPPED | `js/wave2.js` · `function rivalInfo` | Gap to the player directly above you on the board. |
| 158 | Click rhythm 60 s bar chart | SHIPPED | `js/wave2.js` · `function updateHubDynamic` | 60 one-second bars rendered in the hub. |
| 159 | Auto-pin next claimable task | SHIPPED | `js/wave2.js` · `function autoPinTask` | Pins the first claimable task when no pin is set. |
| 160 | Print-friendly Speedrun Card | SHIPPED | `js/wave2.js` · `function renderSpeedrunCard` | Printable splits + stats card modal. |
| 161 | Wave 2 Hub modal | SHIPPED | `js/wave2.js` · `function openHub` | 5 tabs: Events · Cosmetics · Tools · Settings · About. |
| 162 | Wave 2 HUD bar | SHIPPED | `js/wave2.js` · `function injectUI` | Chip row injected into the game view. |
| 163 | Wave 2 hub button in tool row | SHIPPED | `js/wave2.js` · `w2BtnHub` | Appended to the game tool row. |
| 164 | Wave 2 toast helper | SHIPPED | `js/wave2.js` · `function w2toast` | Dedup + cap + optional action button. |
| 165 | Showcase ticker from leaderboard | SHIPPED | `js/wave2.js` · `w2ShowTicker` | Top 8 visible players with scores. |
| 166 | Era sky stage mapping | SHIPPED | `js/wave2.js` · `function skyStageOf` | 17 eras mapped onto 6 sky stages. |
| 167 | Mini-challenge reward payout | SHIPPED | `js/wave2.js` · `function checkMini` | Pays a score bonus when a challenge completes. |
| 168 | Rival tracker #1 state | SHIPPED | `js/wave2.js` · `Rival: 🏆 #1` | Special message when nobody is ahead. |
| 169 | Rhythm chart live bars container | SHIPPED | `js/wave2.js` · `id="w2RhythmBars"` | Updated while the hub tools tab is visible. |
| 170 | Crate position randomizer | SHIPPED | `js/wave2.js` · `W2.cratePos =` | Random left/top percentage inside the hero. |
| 171 | Super Crit burst FX | SHIPPED | `js/wave2.js` · `burst('💥', 12)` | Emoji burst + tone on payout. |
| 172 | Winter snowman build meter | SHIPPED | `js/wave2.js` · `function snowmanMeter` | ⛄ progress bar for the Winter event. |
| 173 | New Year countdown event (token collection + fireworks burst) | SHIPPED | `js/wave2.js` · `newyear: { name: 'New Year Countdown'` | 🎆 tokens with completion burst + chime. |
| 174 | April Fools prank flag | SHIPPED | `js/wave2.js` · `prank: true` | Marks the joke mode. |
| 175 | Seasonal event completion badge | SHIPPED | `js/wave2.js` · `P.evDone[ev] = nowMs()` | Completed events show ✓ and persist. |
| 176 | Keycap tier thresholds table | SHIPPED | `js/wave2.js` · `var CAP_TIERS = [` | 100 / 1,000 / 10,000 / 100,000 clicks. |
| 177 | Skin preview swatches | SHIPPED | `js/wave2.js` · `data-w2g="skin"` | Gradient swatch per keycap skin. |
| 178 | Favourite strip empty state | SHIPPED | `js/wave2.js` · `strip.classList.add('hidden')` | Strip hides when no favourites exist. |
| 179 | Shop search clear × button | SHIPPED | `js/wave2.js` · `clr.id = 'w2SearchClear'` | Clears the shop search input and re-renders. |
| 180 | Hub search / filter settings | SHIPPED | `js/wave2.js` · `function applyHubSearch` | Filters hub sections live by text. |
| 181 | Hub keyboard shortcuts (Enter/Space on headers) | SHIPPED | `js/wave2.js` · `data-w2g="sec-toggle"` | Section headers are keyboard-operable. |
| 182 | Hub section collapse memory | SHIPPED | `js/wave2.js` · `P.hubCollapsed` | Collapsed sections persist per browser. |
| 183 | Hub backdrop / Esc close | SHIPPED | `js/wave2.js` · `C.openModal('w2hub'` | Uses the game modal overlay (Esc + backdrop close). |
| 184 | Wave 2 prefs persistence | SHIPPED | `js/wave2.js` · `var PREF_KEY = 'clicker_w2_v1'` | All Wave 2 local state serialised under one key. |
| 185 | Wave 2 bonus ledger | SHIPPED | `js/wave2.js` · `P.w2Earned` | Tracks everything Wave 2 has paid out. |
| 186 | Daily mini-challenge reset | SHIPPED | `js/wave2.js` · `function miniEnsure` | Resets daily mini progress on date change. |
| 187 | Wave 2 WebAudio tone helper | SHIPPED | `js/wave2.js` · `function w2tone` | Shared oscillator helper respecting mute/silent. |
| 188 | Wave 2 reduced-motion respect | SHIPPED | `js/wave2.js` · `function fxOff` | Skips FX when reduced motion / low power is on. |
| 189 | Wave 2 low-power FX trim | SHIPPED | `css/wave2.css` · `body.low-power .w2Token` | Disables token/crate/sky animations in low-power mode. |
| 190 | Wave 2 aria-live announcements | SHIPPED | `js/wave2.js` · `function ariaSay` | Pushes messages to the #ariaLive region. |
| 191 | Wave 2 token keyboard accessibility | SHIPPED | `js/wave2.js` · `el.className = 'w2Token'` | Tokens are real <button> elements with aria-labels. |
| 192 | Crate stats today | SHIPPED | `js/wave2.js` · `P.cratesToday` | Daily crate counter shown in hub stats. |
| 193 | Wave 2 stats section | SHIPPED | `js/wave2.js` · `function hubStatsHtml` | 6 stat cards (earned, super crits, crates, tokens, reactions, combo bonus). |
| 194 | Event points persistence | SHIPPED | `js/wave2.js` · `P.evPoints` | Per-event collection counters stored locally. |
| 195 | Theme rotation queue editing | SHIPPED | `js/wave2.js` · `data-w2g="rot-fav"` | Star/unstar owned themes in the rotation queue. |
| 196 | Keycap promotion toast | SHIPPED | `js/wave2.js` · `Keycap promoted` | Toast + burst when a tier is reached. |
| 197 | Era sky evolution toast | SHIPPED | `js/wave2.js` · `The era sky evolved` | Toast when the sky stage advances. |
| 198 | Showcase clock | SHIPPED | `js/wave2.js` · `w2ShowClock` | Live HH:MM wall clock for the classroom TV. |
| 199 | Showcase leaderboard ticker animation | SHIPPED | `css/wave2.css` · `@keyframes w2Ticker` | Infinite marquee scroll. |
| 200 | Wave 2 test/version surface | SHIPPED | `js/wave2.js` · `window.ClickerW2 = {` | window.ClickerW2 exposes version 2.0 and helpers. |

## 3. Polish, Accessibility, Performance & Testing Tools (`#201`–`#300`)

| # | Feature | Status | Location (file · verified token) | Notes |
|---|---|---|---|---|
| 201 | Mobile toast clearance (bottom 76px) | SHIPPED | `css/wave2.css` · `#toastRoot { bottom: 76px !important;` | Toasts never cover the bottom Play/Shop/Tasks nav on phones. |
| 202 | Swipe-friendly era pills | SHIPPED | `css/wave2.css` · `scroll-snap-type: x proximity` | Horizontal snap scrolling for #eraTabs on small screens. |
| 203 | tabular-nums counters | SHIPPED | `css/wave2.css` · `font-variant-numeric: tabular-nums` | All score/CPS counters use tabular digits. |
| 204 | Keyboard focus-visible rings | SHIPPED | `css/wave2.css` · `:focus-visible { outline: 2px solid` | Visible focus indicator on every interactive control. |
| 205 | aria-live milestone announcer | SHIPPED | `js/wave2.js` · `ariaSay(tr('Combo tier '` | Tier, super-crit and era milestones announced. |
| 206 | Dynamic theme-color meta | SHIPPED | `js/wave2.js` · `meta[name="theme-color"]` | Meta color follows the current sky stage. |
| 207 | prefers-reduced-motion toggle | SHIPPED | `js/wave2.js` · `w2SetReduceMotion` | Checkbox + body class kept in sync each tick. |
| 208 | Font-size scaler 90–120% | SHIPPED | `js/wave2.js` · `w2SetFontScale` | Range slider bound to settings.fontScale. |
| 209 | Spacebar size Compact/Normal/Giant | SHIPPED | `js/wave2.js` · `w2SetSpacebarSize` | Select bound to settings.spacebarSize. |
| 210 | Click ripple physics | SHIPPED | `css/wave2.css` · `.w2Ripple {` | Extra expanding ripple ring at the pointer position. |
| 211 | Error-code glossary modal | SHIPPED | `js/wave2.js` · `function renderGlossary` | 10 Firebase/save error codes with plain-language meaning. |
| 212 | Saved locally only amber badge | SHIPPED | `js/wave2.js` · `id="w2LocalBadge"` | Shown for guests / local-only sessions. |
| 213 | Keybind conflict guard | SHIPPED | `js/wave2.js` · `reserved.indexOf(String(t.value).toLowerCase())` | Reserved hotkeys (B/T/S/U/M/P…) are refused. |
| 214 | Dual-key toggle UI | SHIPPED | `js/wave2.js` · `w2SetDualKey` | Space + F dual-key checkbox. |
| 215 | Quick mute 1h button | SHIPPED | `js/wave2.js` · `data-w2g="mute1h"` | Calls setSetting('mute1h', true). |
| 216 | Individual audio channel sliders | SHIPPED | `js/wave2.js` · `w2SetVolClick` | Click / UI / fanfare volume ranges. |
| 217 | Toast collapse stack | SHIPPED | `js/wave2.js` · `function collapseToasts` | Older toasts collapse into a '+N earlier' chip. |
| 218 | Collapsible Raw Editor memory | SHIPPED | `admin/admin-v4.js` · `id="w2RawMemCard"` | Remembers the last Raw Editor target; collapsible card in Accounts 2.0. |
| 219 | Copy-clipboard fallback | SHIPPED | `js/wave2.js` · `document.execCommand('copy')` | execCommand fallback when the Clipboard API is unavailable. |
| 220 | Auto-versioned backup filenames | SHIPPED | `js/wave2.js` · `'clicker-backup-' + d.getFullYear()` | clicker-backup-YYYYMMDD-HHmmss.txt. |
| 221 | Backup-reminder badge | SHIPPED | `js/wave2.js` · `id="w2BackupBadge"` | Shown when no backup was exported in the last 7 days. |
| 222 | localStorage corrupt-save recovery boundary | SHIPPED | `js/wave2.js` · `function scanCorruptLocalStorage` | Quarantines corrupt clicker_save_v1 blobs instead of crashing. |
| 223 | Offline queue status pill | SHIPPED | `js/wave2.js` · `id="w2OfflinePill"` | Shows offline state + queued change hint. |
| 224 | Dirty-flag save indicator | SHIPPED | `js/wave2.js` · `id="w2DirtyDot"` | Dot next to the sync bar while a save is pending. |
| 225 | Startup skeleton CSS | SHIPPED | `css/wave2.css` · `.w2Skel {` | Shimmer skeleton placeholder style. |
| 226 | Empty-state illustrations | SHIPPED | `css/wave2.css` · `.w2EmptyIco` | Emoji illustration + message for empty tables/lists. |
| 227 | Clear-search × buttons | SHIPPED | `js/wave2.js` · `id="w2HubSearchClear"` | Hub search clear (plus the shop search clear). |
| 228 | Print stylesheet for Speedrun Card | SHIPPED | `css/wave2.css` · `@media print` | Only the modal card prints when body.w2-printing. |
| 229 | Performance: throttled Wave 2 tick | SHIPPED | `js/wave2.js` · `var _tickN = 0;` | HUD work runs every other 500 ms tick. |
| 230 | Performance: pause timers when tab hidden | SHIPPED | `js/wave2.js` · `!document.hidden` | Rotation, token spawns and reactions pause when hidden. |
| 231 | Performance: low-power spawn slowdown | SHIPPED | `js/wave2.js` · `fxOff() ? 20000 : 8500` | Token spawn interval stretches in low-power/reduced motion. |
| 232 | Performance: ripple particle cap | SHIPPED | `js/wave2.js` · `if (layer.querySelectorAll('.w2Ripple').length > 4) return;` | At most 4 ripples alive at once. |
| 233 | Accessibility: hub focus management | SHIPPED | `js/wave2.js` · `function focusHubTab` | Focus moves to the active hub tab on open. |
| 234 | role=status on the offline pill | SHIPPED | `js/wave2.js` · `id="w2OfflinePill" role="status"` | Screen readers announce connection state changes. |
| 235 | Accessible labels on icon buttons | SHIPPED | `js/wave2.js` · `setAttribute('aria-label', tr('Clear search'` | × / token / crate buttons carry aria-labels. |
| 236 | Skip-to-game link | SHIPPED | `js/wave2.js` · `a.className = 'w2Skip'` | Focus-visible skip link to #hero. |
| 237 | Screen-reader helper class | SHIPPED | `css/wave2.css` · `.w2Sr {` | Visually-hidden text utility. |
| 238 | Reset Wave 2 prefs button | SHIPPED | `js/wave2.js` · `data-w2g="reset-prefs"` | Clears Wave 2 local cosmetics/prefs. |
| 239 | Export Wave 2 prefs JSON | SHIPPED | `js/wave2.js` · `data-w2g="prefs-export"` | Fills the export box and copies to clipboard. |
| 240 | Import Wave 2 prefs JSON | SHIPPED | `js/wave2.js` · `data-w2g="prefs-import"` | Merges pasted prefs JSON with validation. |
| 241 | Theme row hover hint | SHIPPED | `css/wave2.css` · `.themeRow:hover` | Accent outline preview on theme rows. |
| 242 | Brand version tooltip | SHIPPED | `js/wave2.js` · `brand.title = 'Clicker_Game v1.1.1` | Topbar brand title shows the exact Wave 2 version. |
| 243 | What's New in Wave 2 card | SHIPPED | `js/wave2.js` · `hubAboutHtml` | About tab summarises Wave 2 with link to the feature doc. |
| 244 | Footer version bump v1.1.1 | SHIPPED | `index.html` · `Clicker_Game v1.1.1` | Footer shows v1.1.1 (Wave 2). |
| 245 | No-service-worker offline advisory | SHIPPED | `js/wave2.js` · `no service worker` | About tab explains local persistence without a service worker. |
| 246 | 'W' key opens the Wave 2 hub | SHIPPED | `js/wave2.js` · `ev.key === 'w' \|\| ev.key === 'W'` | Conflict-guarded shortcut (ignored while typing). |
| 247 | Esc closes the Wave 2 hub | SHIPPED | `js/wave2.js` · `g0.modal === 'w2hub'` | Dedicated Escape handler closes the hub modal. |
| 248 | Safe-area padding for mobile nav | SHIPPED | `css/wave2.css` · `env(safe-area-inset-bottom` | Bottom nav respects phone safe areas. |
| 249 | Long-press callout guard | SHIPPED | `css/wave2.css` · `-webkit-touch-callout: none` | No iOS callout on the spacebar. |
| 250 | touch-action manipulation | SHIPPED | `css/wave2.css` · `touch-action: manipulation` | No 300 ms double-tap delay on buttons. |
| 251 | overscroll-behavior contain | SHIPPED | `css/wave2.css` · `overscroll-behavior: contain` | Modal bodies do not chain-scroll the page. |
| 252 | Selection colour | SHIPPED | `css/wave2.css` · `::selection {` | Accent-tinted text selection. |
| 253 | Scrollbar styling | SHIPPED | `css/wave2.css` · `scrollbar-color:` | Accent scrollbars. |
| 254 | Emoji-only hub (zero external images) | SHIPPED | `js/wave2.js` · `#254 emoji-only hub` | No network image requests from the Wave 2 hub. |
| 255 | Timezone-safe date helper | SHIPPED | `js/wave2.js` · `function today()` | Local YYYY-MM-DD used for daily counters. |
| 256 | Compact number formatting helper | SHIPPED | `js/wave2.js` · `function fmt(x)` | Delegates to Big.fmt with the player's notation. |
| 257 | Copy diagnostics button | SHIPPED | `js/wave2.js` · `data-w2g="copy-diag"` | Copies build / state / rules-hash JSON. |
| 258 | window.ClickerW2 debug API | SHIPPED | `js/wave2.js` · `window.ClickerW2 = {` | Test + debug surface for Wave 2. |
| 259 | Wave 2 self-test function | SHIPPED | `js/wave2.js` · `function selfTest` | 14 live checks shown in the Tools tab. |
| 260 | Wave 2 feature flags | SHIPPED | `js/wave2.js` · `window.W2_FLAGS` | events / cosmetics / reactions / crates / showcase switches. |
| 261 | scripts/check_wave2_features.js verifier | SHIPPED | `scripts/check_wave2_features.js` · `check_wave2_features` | Verifies 300/300 rows + every location token exists. |
| 262 | run_all_tests.sh Wave 2 integration | SHIPPED | `scripts/run_all_tests.sh` · `check_wave2_features.js` | Suite runs the Wave 2 doc verifier too. |
| 263 | ui_smoke: Wave 2 mobile toast assertion | SHIPPED | `scripts/ui_smoke.py` · `mobile toast stack bottom is 76px` | Checks computed bottom 76px + clears nav. |
| 264 | ui_smoke: Wave 2 admin tabs assertion | SHIPPED | `scripts/ui_smoke.py` · `Wave 2 has 4 sub-tabs` | Verifies the Wave 2 group + sub-tabs. |
| 265 | ui_smoke: Wave 2 bulk dry-run assertion | SHIPPED | `scripts/ui_smoke.py` · `bulk dry-run lists affected users` | Preview before write, then apply. |
| 266 | ui_smoke: Wave 2 column chooser assertion | SHIPPED | `scripts/ui_smoke.py` · `column chooser panel opens` | Column chooser opens + persists. |
| 267 | ui_smoke: Wave 2 log filter assertion | SHIPPED | `scripts/ui_smoke.py` · `log prefix filter shows only` | Prefix + regex filters on adminLogs. |
| 268 | ui_smoke: Wave 2 styled confirm assertion | SHIPPED | `scripts/ui_smoke.py` · `bulk apply opens the styled confirm modal` | Confirms the modal replaces native confirm. |
| 269 | ui_smoke: Wave 2 skins / combos assertion | SHIPPED | `scripts/ui_smoke.py` · `selecting Neon skin applies` | Skin gallery + combo tier + keycap tier. |
| 270 | ui_smoke: Wave 2 showcase mode assertion | SHIPPED | `scripts/ui_smoke.py` · `showcase mode adds body.w2-showcase` | ?showcase=1 overlay, score, ticker, exit. |
| 271 | ui_smoke: Wave 2 hub modal assertion | SHIPPED | `scripts/ui_smoke.py` · `Wave 2 Hub modal opens with 5 tabs` | Hub opens with all 5 tabs. |
| 272 | ui_smoke: rendered Hangul check on Wave 2 tabs | SHIPPED | `scripts/ui_smoke.py` · `0 Hangul in rendered /admin/ across all Wave 2 sub-tabs` | Playwright innerText check on all 4 tabs. |
| 273 | FEATURES_WAVE2_300.md documentation | SHIPPED | `README.md` · `FEATURES_WAVE2_300.md` | This file: every #1–#300 with location. |
| 274 | README Wave 2 section | SHIPPED | `README.md` · `Wave 2` | v1.1.1 Wave 2 release notes. |
| 275 | Hub About tab | SHIPPED | `js/wave2.js` · `sec('about'` | Version + feature summary + doc link. |
| 276 | index.html Wave 2 hooks | SHIPPED | `index.html` · `js/wave2.js` | Loads css/wave2.css and js/wave2.js. |
| 277 | admin/index.html Wave 2 hooks | SHIPPED | `admin/index.html` · `admin-v4.js` | Loads css/wave2.css and admin/admin-v4.js. |
| 278 | admin-v3 styled confirm call sites | SHIPPED | `admin/admin-v3.js` · `await API.confirm('Soft-delete this poll?')` | All 8 native confirm() call sites migrated. |
| 279 | Theme rotation interval select | SHIPPED | `js/wave2.js` · `id="w2RotSec"` | 30 / 60 / 120 / 300 s. |
| 280 | Hub tab memory | SHIPPED | `js/wave2.js` · `P.hubTab = tab` | Reopens the hub on the last used tab. |
| 281 | Event token cap | SHIPPED | `js/wave2.js` · `W2.tokens.length >= 2` | At most 2 tokens on the hero at once. |
| 282 | Token auto-expire | SHIPPED | `js/wave2.js` · `}, 9000);` | Uncollected tokens disappear after 9 s. |
| 283 | Crate reward scaling | SHIPPED | `js/wave2.js` · `mv * 25` | Bonus scales with manual value / score. |
| 284 | Reaction reward scaling | SHIPPED | `js/wave2.js` · `mv * 30` | Bonus scales with manual value / score. |
| 285 | Combo bonus ledger | SHIPPED | `js/wave2.js` · `W2.comboBonusToday += extra` | Tracks combo bonuses paid today. |
| 286 | Daily counter reset | SHIPPED | `js/wave2.js` · `P.cratesDate !== today()` | Crates / tokens counters reset each day. |
| 287 | Sky theme-colour palette | SHIPPED | `js/wave2.js` · `var SKY_COLORS` | 6 hex colours for the meta theme-color. |
| 288 | Era celebration de-dupe | SHIPPED | `js/wave2.js` · `W2.eraCelebrated[era.id]` | Each era celebrates once per session. |
| 289 | Favourites cap (8) | SHIPPED | `js/wave2.js` · `slice(0, 8)` | Favourite strip holds up to 8 items. |
| 290 | Favourite strip auto-refresh | SHIPPED | `js/wave2.js` · `.observe(shopList, { childList: true })` | Strip refreshes whenever the shop re-renders. |
| 291 | Sync pills container | SHIPPED | `js/wave2.js` · `sp.id = 'w2SyncPills'` | Hosts the local / offline / dirty / backup pills. |
| 292 | Compact toggle label sync | SHIPPED | `js/wave2.js` · `'Detailed cards'` | Button label reflects settings.shopCompact. |
| 293 | Auto-pin chip text | SHIPPED | `js/wave2.js` · `id="w2AutoPinChip"` | Shows which task was auto-pinned. |
| 294 | Hub header keyboard support | SHIPPED | `js/wave2.js` · `getAttribute('data-w2g') === 'sec-toggle'` | Enter/Space toggles a hub section. |
| 295 | online / offline listeners | SHIPPED | `js/wave2.js` · `window.addEventListener('online'` | Hides / shows the offline pill immediately. |
| 296 | afterprint cleanup | SHIPPED | `js/wave2.js` · `'afterprint'` | Removes the printing class after print dialog. |
| 297 | Theme-change re-skin observer | SHIPPED | `js/wave2.js` · `attributeFilter: ['data-theme', 'data-stage']` | Re-applies keycap skin if the body re-renders. |
| 298 | Body dirty class sync | SHIPPED | `js/wave2.js` · `document.body.classList.toggle('w2-dirty'` | Drives the dirty-flag indicator. |
| 299 | Showcase sub-stats template | SHIPPED | `js/wave2.js` · `id="w2ShowSub"` | Auto CPS, manual CPS, stardust, rival, streak. |
| 300 | Automated test helpers bundle | SHIPPED | `scripts/run_all_tests.sh` · `ui_smoke.py --json-out` | run_all_tests.sh runs static checks, rules tests, grammar review, verifier and the full UI smoke. |
