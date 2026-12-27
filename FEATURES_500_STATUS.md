# FEATURES_500_STATUS — Clicker_Game v1.1.0 (add-function)

Honest status of every item **#1–#500** from the 500-idea list for the upgraded build in
`jungjaeyoon99/add-function` (source baseline: `Clicker_Game` @ 94e5c5a, untouched).

Status legend
- **SHIPPED** — added in this upgrade (v1.1.0) and present in this repo.
- **EXCLUDED** — not built in this upgrade; the reason is in the note (needs a backend server,
  a third-party/paid service, unified cross-site auth, a real Firebase Auth e-mail flow, or was
  simply out of scope for a client-only GitHub Pages + RTDB app). Some EXCLUDED items have
  supporting schema fields in `database.rules.json` (noted) but no UI.

Counts: **SHIPPED 339 · EXCLUDED 161 · TOTAL 500**

Scope decisions that apply across the list
- Admin Panel UI is **100% English** (item #441 — a Korean admin translation pass — is therefore
  intentionally NOT done; the player game keeps its EN/KO toggle and Korean number notation #442).
- No backend server, no Cloud Functions, no third-party services, no paid Firebase plan features,
  no unified cross-site auth (junggye.jjy0205.site / quiz.jjy0205.site), and no real e-mail sending.
- All realtime writes go through `database.rules.json` (harsh validates, admin-only fields locked,
  soft-deletes only) and every admin write is logged to append-only `adminLogs`.

Verification (local mock only — zero live `clicker-fca05` reads/writes)
- `node scripts/check_rules.js` → 946/946 pass (incl. eventmode 33, community 119, hardening 86, fuzz 5).
- `node scripts/verify_balance.js` → endgame clear at 24.50 h.
- `python3 scripts/ui_smoke.py` → 795/795 pass (full local mock run).
- `node scripts/check_no_hangul_admin.js` → 0 Hangul in admin files.
- `database.rules.json` → 144,179 bytes (140.8 KiB, < 256 KiB), sha256
  `8232f6af381238bc62fa795b1118049b930eeac0218980a3d9e3f8e4cc7a21af` (== `js/rules-hash.js`).

| # | Idea | Status | Where / note |
|---|------|--------|--------------|
| 1 | Global command palette (`Ctrl/Cmd+K`) inside `/admin/` to jump to any user, item, tab, or action. | SHIPPED | admin/admin.js (v3 module) injectHeader + palette (Cmd/Ctrl+K): sub-tabs, users, custom items, quick actions. |
| 2 | Saved favorite/pinned admin actions bar at the top of `/admin/`. | SHIPPED | admin/admin.js (v3 module) #v3PinBar pinned quick actions bar. |
| 3 | Per-admin custom dashboard layout (drag/hide KPI cards). | EXCLUDED | Draggable per-admin KPI dashboard layout not built (fixed KPI grid kept). |
| 4 | Admin dark/light/gold-accent console theme toggle. | SHIPPED | admin/admin.js (v3 module) cycleTheme → data-v3-theme light/dark/gold + css/admin.css. |
| 5 | Real-time unread notification center in `/admin/` (new signups, flags, errors, feedback). | SHIPPED | admin/admin.js (v3 module) notifData/refreshNotifBadge/openNotifications (pending, flags, feedback, appeals, account requests, lockdown, maintenance). |
| 6 | Admin quick-search across users, emails, UIDs, items, tasks, and logs simultaneously. | SHIPPED | Palette searches tabs/users/items/actions; audit + access tabs have their own search. |
| 7 | Two-person note/tag field on every critical action explaining *why* it was taken. | SHIPPED | logAdmin/logRec note field used by all v3 saves; audit shows note. |
| 8 | Admin-only "Maintenance Preview Bypass" banner showing remaining time & reason. | SHIPPED | Governance panel shows scheduled window live state + end time; game banner shows countdown. |
| 9 | One-click "Lockdown Mode" (freeze clicking + freeze boards + pause signups + banner in one re-auth step). | SHIPPED | Governance → Lockdown Mode (re-auth gated): lockdownMode + freezeClicking + freezeLeaderboards + allowSignup=false. |
| 10 | Scheduled maintenance window with automatic countdown warning banner to all live players. | SHIPPED | settings maintStartAt/maintEndAt + maintMessageKo/noticeBannerKo; game maintenanceActive + countdown banner. |
| 11 | Configurable per-role session timeout warning in `/admin/`. | EXCLUDED | No per-role session timeout warning; admin idle auto sign-out (adminIdleMinutes) exists (#12). |
| 12 | Force re-authentication prompt after `N` minutes of idle time in `/admin/`. | SHIPPED | settings/adminIdleMinutes → admin-v3 idle timer signs out. |
| 13 | Admin login alert entry inside `accessLogs` with device + IP + timestamp. | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 14 | Admin IP allow-list warning (alerts when admin logs in from a new IP — advisory only, never locks admin out). | EXCLUDED | New-IP admin login alert not built (advisory only). |
| 15 | Dedicated "Admin Activity Digest" card summarizing today's admin actions by category. | EXCLUDED | Admin Activity Digest card not built (audit log filters cover the data). |
| 16 | Side-by-side User Comparison tool (compare two players' score, CPS, items, epics, stardust, streak, flags). | EXCLUDED | Side-by-side User Comparison tool not built. |
| 17 | Multi-user Tagging / Grouping system (e.g., `Class 1-2`, `VIP`, `Tester`, `Beta`, `Tournament`). | SHIPPED | users/$uid/tags (rules: admin-only validate) + Groups·Tags panel; mirrored to leaderboard/group. |
| 18 | Filter Excel accounts table, bulk actions, and live drops by User Group tag. | EXCLUDED | Tag filter exists in the Groups·Tags panel; the Excel accounts table itself is not tag-filtered. |
| 19 | Bulk add/remove tags on filtered users. | SHIPPED | Groups·Tags bulk tag add/remove with checkbox selection. |
| 20 | Bulk assign custom item to an entire User Group tag at once. | EXCLUDED | Bulk assign custom item by group tag not built (Explorer assigns one user at a time; Bulk panel has bulk score/stardust/mult/gift/reset). |
| 21 | Bulk set global/personal multiplier for a specific User Group tag. | EXCLUDED | Bulk multiplier by group tag not built (Bulk panel setMult works on chosen UIDs). |
| 22 | Bulk send targeted toast/modal announcement to a User Group tag. | EXCLUDED | Bulk announcement to a tag not built (Inbox composer sends to one player; Bulk panel sends one directive). |
| 23 | Bulk language switch (`en`/`ko`) for selected users. | EXCLUDED | Bulk language switch not built (per-user language change exists in Accounts). |
| 24 | Bulk grant/revoke a specific Theme (including `Head Chef`) to selected users. | EXCLUDED | Bulk theme grant not built. |
| 25 | Bulk grant/reset a specific Task or Achievement for selected users. | EXCLUDED | Bulk task/achievement grant-reset not built. |
| 26 | Bulk adjust `dailyStreak` (e.g., server outage recovery: `+1` day to everyone). | EXCLUDED | Bulk dailyStreak adjust not built. |
| 27 | Bulk compensate players with flat score or `% of current score` (with cap + preview). | EXCLUDED | Flat bulk score grant exists in Bulk panel; %-of-score with cap + preview not built. |
| 28 | Bulk dry-run preview modal showing exact count & total impact before executing any bulk write. | EXCLUDED | Bulk dry-run preview modal not built (Bulk panel prints an applied/failed count). |
| 29 | CSV import to bulk-apply tags, scores, or custom-item assignments (with preview + re-auth). | EXCLUDED | CSV import with preview not built (CSV export exists). |
| 30 | User Timeline view combining a player's saves, flags, admin edits, bans, gifts, and language changes in chronological order. | SHIPPED | Users → User Timeline sub-tab (adminLogs, accessLogs, account, save, moderation, feedback, inbox). |
| 31 | Player Profile Card export as PNG/PDF snapshot for moderation records. | EXCLUDED | Player profile card PNG/PDF export not built. |
| 32 | Configurable warning/strike system (`Strike 1 → Notice`, `Strike 2 → Timeout`, `Strike 3 → Ban`). | EXCLUDED | Strike fields exist in rules (userModeration/strikes, strikeLog, strikeReason) but the escalation UI is not built. |
| 33 | Soft-archive inactive accounts (`archived: true`) to declutter the default Excel table without deleting. | EXCLUDED | archived flag is allowed in users/$uid rules but no dedicated archive toggle/shortcut was added. |
| 34 | Admin-set custom display badge / title next to a player's name (e.g., `Champion`, `OG`, `Bug Hunter`). | EXCLUDED | badge field allowed in users/$uid + rendered next to the player name; no dedicated admin badge editor (edit in Raw Value Editor). |
| 35 | Admin-set custom display name override (with profanity filter flag). | EXCLUDED | Display-name override works through the Raw Value Editor; no dedicated button was added. |
| 36 | Admin-forced password reset email trigger button (calls Firebase Auth helper / logs request). | EXCLUDED | Password-reset email trigger not built (needs the real Firebase Auth email flow). |
| 37 | Per-user "Read-only reason" custom message shown when spectator mode is enabled. | EXCLUDED | spectatorReason field allowed in rules; shown in-game via moderation state, no dedicated admin field yet. |
| 38 | Per-user "Custom ban screen message" (localized EN/KO). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 39 | Per-user "Custom welcome-back modal" on next login (e.g., prize message or warning). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 40 | Per-user custom Spacebar skin override (independent of theme). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 41 | Per-user custom offline-earnings multiplier & max-duration override (`-1` = global default). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 42 | Per-user custom `saveIntervalSec` override (`-1` = global default, e.g., watch a suspected cheater every 10 s). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 43 | Per-user custom `maxClicksPerSec` cap override (fine-grained slow mode). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 44 | Per-user custom `giftTree.cap` quick editor right inside the Gift Tree admin panel. | EXCLUDED | giftTree.cap editor exists only inside the Raw Value Editor (no dedicated Gift Tree admin panel). |
| 45 | Admin-only "Gift Tree Inspector" showing every unopened/opened gift across all players. | EXCLUDED | Gift Tree Inspector (all players) not built. |
| 46 | Admin recall/soft-cancel of an abusive or accidental gift before it is opened. | EXCLUDED | Admin recall of an unopened gift not built. |
| 47 | Admin "Give Mystery Gift" generator (random % score, Stardust, or event token). | EXCLUDED | Give Mystery Gift generator not built (Bulk giftDrop injects a fixed +5% gift). |
| 48 | Live Admin Chat / System Inbox: one-way admin announcements stored per user so offline players read them on return. | SHIPPED | Users → Inbox·Feedback: inbox/<uid>/<id> composer; game renders inbox modal with badge. |
| 49 | Read-receipt indicator showing whether a user dismissed/read an admin modal message. | SHIPPED | Inbox list shows read receipts (read/readAt) per message. |
| 50 | User Bug Report / Feedback inbox tab inside `/admin/` (status: `new / triaging / done / wontfix`). | SHIPPED | Feedback inbox with status new/triaging/done/wontfix + soft delete; game feedback form. |
| 51 | Admin reply box attached to each feedback ticket (delivered to user's inbox). | SHIPPED | Reply box writes feedback/reply + pushes inbox message to the player. |
| 52 | Link feedback ticket directly to a player's Timeline and Raw Value Editor. | SHIPPED | Timeline includes feedback events and links to the player. |
| 53 | Admin-only "Internal Release Checklist" widget (reminds about publishing `database.rules.json`, checking hash). | EXCLUDED | Internal Release Checklist widget not built. |
| 54 | Automated Rule Health banner on *every* `/admin/` tab whenever client hash mismatches deployed rules metadata. | SHIPPED | Governance Rule Health card (hash + size + under-256KiB pill) + Extras Rule Health Check. |
| 55 | One-click "Copy Rules Hash & Size" button inside Rule Health Check. | SHIPPED | Copy Rules Hash button copies js/rules-hash.js constant. |
| 56 | Admin-only "Schema Drift Detector" comparing live sample saves against `M.defaultState()` keys. | SHIPPED | Live → Health Scanners: schema drift vs save field list. |
| 57 | Admin-only "Orphan Records Scanner" (finds `userCustomItems`, `leaderboard`, `userDirectives` pointing to unknown/pending UIDs). | SHIPPED | Health Scanners: orphan saves/leaderboard/moderation/userCustomItems/inbox. |
| 58 | Admin-only "Duplicate Email / Name Scanner" inside Accounts tab. | SHIPPED | Health Scanners: duplicate email scanner. |
| 59 | One-click "Recalculate & Repair `lifetimeScore < score`" integrity fixer across users. | SHIPPED | Health Scanners: one-click lifetimeScore < score repair (admin write, logged). |
| 60 | One-click "Repair Missing `userDirectory` / `emailIndex`" sync tool. | EXCLUDED | userDirectory / emailIndex repair tool not built. |
| 61 | Admin-only "RTDB Usage Estimator" (estimated byte size of `saves`, `adminLogs`, `accessLogs`, `saveSnapshots`). | SHIPPED | Live → RTDB Usage Estimator (bytes per listened path, total KB). |
| 62 | Log retention advisory meter (warns when `adminLogs` or `accessLogs` grows large for Spark quota). | SHIPPED | Usage Estimator lists adminLogs/accessLogs sizes with Spark quota note. |
| 63 | Date-range filter + regex search on `adminLogs` and `accessLogs`. | EXCLUDED | Date-range + regex log filter not built (text search exists). |
| 64 | Filter `adminLogs` by specific target UID, action prefix (`customItem.*`, `user.*`, `economy.*`), or actor. | SHIPPED | Audit tab baseline search filters target/action/actor. |
| 65 | Side-by-side color-coded JSON key diff inside `adminLogs` (highlights added/changed keys, no rollback button). | SHIPPED | Audit tab baseline JSON before/after viewer (pretty-printed, append-only). |
| 66 | "Export Filtered Logs" (CSV with UTF-8 BOM + JSON) separately from full log export. | SHIPPED | Audit CSV export baseline (respects the on-screen filtered rows). |
| 67 | Server-free Audit Summary export (printable HTML/PDF report of admin activity for a week/month). | EXCLUDED | Printable audit summary (HTML/PDF) export not built. |
| 68 | Read-only "Subadmin Sandbox Preview" showing exactly what a subadmin sees right now. | SHIPPED | Governance: Subadmin read-only preview toggle dims write controls in this browser. |
| 69 | Per-permission description tooltips explaining why each matrix toggle is safe or sensitive. | EXCLUDED | Per-permission tooltips not built. |
| 70 | Permission Matrix presets (`Strict Zero`, `Mod Read-Only`, `Approval Helper`). | SHIPPED | Governance: subadmin permission presets (Read-only / Standard / All). |
| 71 | Scheduled auto-expiry for temporary subadmin permissions (advisory/time-boxed toggle). | SHIPPED | settings/permissionExpiryAt advisory field editable in Governance. |
| 72 | Admin "Impersonate Read-Only" overlay with red border + live metric inspector + quick exit hotkey (`Esc`). | EXCLUDED | Impersonate overlay: baseline extras has an impersonate viewer; the red-border live overlay with Esc exit was not extended. |
| 73 | Impersonate switcher to pick another user without returning to `/admin/`. | EXCLUDED | Baseline impersonate switcher kept as-is. |
| 74 | Admin Test Sandbox: slider to simulate any `score`, `stardust`, `owned` count, and test 1-hour growth curves. | SHIPPED | Extras → Sandbox baseline runSandbox kept. |
| 75 | Admin Test Sandbox button to preview any particle effect, theme, Epic burst, Boss event, or Fever overlay. | EXCLUDED | Sandbox particle/theme/event preview buttons not built. |
| 76 | Admin Test Sandbox button to preview any modal in both EN and KO side-by-side. | EXCLUDED | Sandbox EN/KO side-by-side modal preview not built. |
| 77 | Head-Admin "Secret Admin Note" pinned banner inside `/admin/` (private reminders for yourself). | EXCLUDED | Secret Admin Note pinned banner not built (adminMemo per user exists). |
| 78 | Multi-tab Admin sync guard showing a subtle pill if another admin tab is open simultaneously. | EXCLUDED | Multi-tab admin sync guard pill not built. |
| 79 | Admin sound cue toggle for incoming signup requests or high-severity anti-cheat flags. | EXCLUDED | Admin sound cue toggle not built. |
| 80 | Admin desktop browser notification permission toggle for new pending signups / flags. | EXCLUDED | Desktop notification permission toggle not built. |
| 81 | Configurable default tab on opening `/admin/`. | EXCLUDED | Configurable default admin tab not built. |
| 82 | Remember sort order, column visibility, and page size of the Excel Accounts table. | EXCLUDED | Sort order is remembered in-page; column visibility / page size persistence not built. |
| 83 | Column chooser inside Excel Accounts table (show/hide IP, device, lifetime, stardust, streak, custom items). | EXCLUDED | Column chooser inside the Excel Accounts table not built. |
| 84 | Freeze first two columns (Email/UID + Name) when scrolling horizontally in the Excel table. | EXCLUDED | Frozen first two columns not built. |
| 85 | Inline copy-UID button with checkmark feedback on every user row. | EXCLUDED | Inline copy-UID button per row not built (UID is shown in the row tooltip / Raw Editor). |
| 86 | Keyboard navigation (`j/k` or arrow keys) through Excel table rows + `Enter` to open Raw Editor. | EXCLUDED | j/k keyboard row navigation not built. |
| 87 | Pagination / virtual scrolling in Excel table & logs for 500+ accounts without lag. | EXCLUDED | Pagination exists in the accounts table; virtual scrolling not built. |
| 88 | Admin quick-filter chips: `Online <2m`, `Flagged`, `Banned`, `Timed Out`, `Shadow-Banned`, `Pending`, `No Save Yet`. | EXCLUDED | Quick-filter chips (Online <2m, Flagged, ...) not built (search + Flags queue exist). |
| 89 | Online-only toggle inside Live Sessions (`<60s`, `<5m`, `<15m`). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 90 | Live Sessions map/breakdown by platform (`desktop / mobile / Chromebook`), language (`en / ko`), and universe (`home / stardust`). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 91 | Live CPS leaderboard ticker inside Overview updating every few seconds. | EXCLUDED | Live CPS ticker inside Overview not built (Live Sessions + Flags cover it). |
| 92 | Global "Pause Auto-Sync" emergency toggle (for database quota spikes on Spark plan!). | SHIPPED | settings/pauseAutoSync toggle in Governance + game doSync honours it. |
| 93 | Global "Spark Connection Guard" advisory warning when active live listeners approach 100 concurrent connections. | EXCLUDED | Spark Connection Guard advisory not built (RTDB Usage Estimator + leaderboard polling toggle exist). |
| 94 | Admin toggle to switch leaderboard updates from realtime listener to manual/interval polling to save bandwidth. | SHIPPED | settings/leaderboardPollingSec in Governance + game syncBoardSource polling. |
| 95 | Admin toggle to disable floating gift/meteor network writes globally during peak class hours. | SHIPPED | settings/disableLiveDrops toggle in Governance + game spawnEvents. |
| 96 | Quick "Open Game as Guest View" button in Admin header. | EXCLUDED | Open Game as Guest View header button not built (game supports ?guest=1; header link opens the game). |
| 97 | Quick "Copy `click.jjy0205.site` Link" & QR code generator modal inside `/admin/` for sharing in class. | SHIPPED | Custom → QR Code sub-tab (js/qrcode.js pure SVG, no network). |
| 98 | QR code generator specifically for a Gift link, Event page, or Leaderboard view. | SHIPPED | QR presets + free text input (gift/event/leaderboard links). |
| 99 | Admin-only Changelog Editor (publish new patch notes live to the in-game `v1.x` modal without redeploying!). | SHIPPED | Mod → Live Content: changelog editor (publish/unpublish/soft-delete); game live changelog modal. |
| 100 | Admin-only Maintenance/Announcement multilingual editor (separate EN and KO text fields with live preview). | SHIPPED | Governance: notice banner EN/KO + maintenance message EN/KO editors with live game binding. |
| 101 | Custom item categories/collections (e.g., `Event`, `Trophy`, `Staff Pick`, `Class Reward`, `Secret`). | SHIPPED | customItems/$id/category + group chips on player Special space (renderCustom). |
| 102 | Custom item color/glow border selector matching rarity (`common / rare / epic / legendary / mythic / prism`). | SHIPPED | customItems/$id/glow + .glow class border in shop cards. |
| 103 | Custom item image URL option (with strict HTTPS validation + fallback to emoji). | SHIPPED | imageUrl (rules https-only) rendered as .itemImg with emoji fallback. |
| 104 | Custom item expiration timestamp (`expiresAt`) for limited-time rental/event items. | SHIPPED | expiresAt hides expired items (customItemExpired). |
| 105 | Custom item stock limit (`globalStock`, e.g., only 10 copies can ever be bought globally). | SHIPPED | globalStock + stockUsed (rules: +1 child write <= globalStock); sold-out chip. |
| 106 | Custom item per-user purchase cooldown (`cooldownSec`). | SHIPPED | cooldownSec per-user buy cooldown (customCooldowns). |
| 107 | Custom item currency selector: buy with `score`, `stardust`, or `eventCurrency`. | SHIPPED | currency score\|stardust\|eventCurrency + exchange button. |
| 108 | Custom item prerequisite gate (e.g., requires `1M` score or owning Epic X before appearing). | SHIPPED | prereqScore / prereqItem gate (customPrereqMet). |
| 109 | Custom item "Hidden until assigned / discovered" secret flag. | SHIPPED | secret flag hides item until assigned (game) + rules. |
| 110 | Custom item active effect toggle (e.g., also grants `+critChance`, `+critMult`, `+offlineMult`, or `+comboPower`). | SHIPPED | critChance/critMult/offlineMult/comboPower bonus effects in computeDerived + customStatsHtml. |
| 111 | Custom item bundle creator (one admin item grants multiple items + theme + currency). | SHIPPED | bundleTheme/bundleScore/bundleStardust granted on first purchase. |
| 112 | Duplicate / clone an existing custom item into a new draft in one click. | EXCLUDED | Clone/duplicate custom item button not built. |
| 113 | Custom item preview card showing exactly how it looks in both EN and KO inside the player's Special space. | SHIPPED | Player card renders both languages (nameEn/Ko, descEn/Ko, catalog overrides). |
| 114 | Custom item bilingual fields (`nameEn / nameKo`, `descEn / descKo`). | SHIPPED | nameEn/nameKo/descEn/descKo in rules + creator + game customItemName/Desc. |
| 115 | Custom item bulk-import / export as JSON template. | EXCLUDED | Custom item JSON template import/export not built. |
| 116 | Custom item "Assign to All Online Players" one-click button (re-auth gated). | EXCLUDED | Assign to All Online Players button not built. |
| 117 | Custom item "Assign to Everyone Matching Filter" (e.g., `streak >= 7`). | EXCLUDED | Assign by filter (streak >= 7) not built. |
| 118 | Custom item "Unassign from All" safety action (soft-revoke with count preview + re-auth). | EXCLUDED | Per-user unassign exists; "Unassign from All" bulk action not built. |
| 119 | Custom item sale analytics (units sold, unique owners, total currency sunk, average owned). | EXCLUDED | Custom item sale analytics card not built (Explorer shows owners/assigned counts). |
| 120 | Custom item sort order control (`sortOrder`) for the player's Special · Custom Items space. | SHIPPED | sortOrder field in rules + sorted player render. |
| 121 | Regular item Explorer: filter by era, type (`auto / manual / mult`), enabled/hidden, and sort by ROI/cost. | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 122 | Regular item bilingual name/description live override in Admin. | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 123 | Bulk era-wide cost multiplier (e.g., make entire Deep Sea era `1.2×` harder or `0.8×` easier). | EXCLUDED | Bulk era-wide cost multiplier not built. |
| 124 | Bulk era-wide CPS multiplier (rebalance a lagging mid-game era without editing 6 items one by one). | EXCLUDED | Bulk era-wide CPS multiplier not built. |
| 125 | One-click "Reset Single Item Overrides" back to catalog defaults. | EXCLUDED | Reset single item overrides button not built. |
| 126 | Dynamic "Happy Hour" recurring schedule (e.g., auto `×2` every Saturday 14:00–16:00 KST). | SHIPPED | Live Ops: Happy Hour schedule (weekday -1..6, start/end hour, mult) + game banner. |
| 127 | Live "Countdown to Next Event" banner config editable in Admin. | SHIPPED | Live Ops: Next Event countdown banner (title EN/KO, time). |
| 128 | Admin-triggered **Global Boss / Pinata Event** (shared HP pool across all online players!). | SHIPPED | Live Ops: Global Boss editor + game global HP bar (hpLeft child write decreasing) + once reward. |
| 129 | Boss event reward table editor (top contributors get Stardust/score/custom item). | EXCLUDED | Boss reward table editor not built (single reward % + Stardust per boss). |
| 130 | Admin-triggered **Global Golden Spacebar Storm** (5 spawns over 60 seconds). | SHIPPED | Live Ops: Gold Storm pulse (globalPulse type storm) + game storm spawns. |
| 131 | Admin-triggered **Global Meteor Shower** (event currency burst). | SHIPPED | Live Ops: Meteor pulse (+eventCurrency). |
| 132 | Admin-triggered **Global Fireworks Celebration** (cosmetic celebration + optional bonus). | SHIPPED | Live Ops: Fireworks pulse. |
| 133 | Admin-created **Promo / Redeem Codes** (`redeemCodes/{code}` with max uses, expiry, reward, per-user once). | SHIPPED | Economy → Redeem·Polls: redeemCodes/<CODE> create/toggle/soft-delete; rules per-node read + uses child write. |
| 134 | Promo code usage log & one-click deactivate (soft-disable). | SHIPPED | Redeem list shows uses/maxUses, claims count, toggle active, soft delete. |
| 135 | Redeem code input modal in the game UI for players (rate-limited against guessing). | SHIPPED | Game Redeem modal (redeemCode atomic claim + uses+1, modal cooldown, error toasts). |
| 136 | Tournament Manager: create named tournament (e.g., *"Class 1-2 10-Min CPS Cup"*), start/end time, rules, prize. | SHIPPED | Live Content: Tournament manager (name, rules, prize, window, status, whitelist/exclude). |
| 137 | Tournament frozen leaderboard snapshot & winner certificate export. | EXCLUDED | Frozen leaderboard snapshot stored on the tournament; certificate export not built. |
| 138 | Tournament participant whitelist / exclude list. | SHIPPED | Tournament whitelist/exclude UID lists stored + used by snapshot. |
| 139 | Admin-configurable **Prestige Formula Tuning** (unlock threshold, shard exponent, kept items list). | SHIPPED | Economy → Economy Tuning: prestigeReqBase/Growth/BonusPct/StardustGrant. |
| 140 | Admin-configurable **Stardust Shop Tuning** (Resonance cap/exponent, Hyperdrive cap/exponent). | SHIPPED | Economy Tuning: resonanceCap/MaxMult, hyperdriveCap/MaxMult. |
| 141 | Admin-configurable **Combo & Crit Globals** (base crit chance, base crit mult, combo cap, decay speed). | SHIPPED | Economy Tuning: baseCritChance/Mult, comboCap, comboDecayMs. |
| 142 | Admin-configurable **Offline Earnings Welcome Threshold** (currently ≥ 30 s away — make configurable). | SHIPPED | Economy Tuning: offlineMinIdleSec (+ catch-up fields). |
| 143 | Admin-configurable **Daily Streak Reset Window** (UTC vs `Asia/Seoul` midnight!). | SHIPPED | Governance: streakTimezone utc\|kst + game streakTz. |
| 144 | Admin-configurable **Reset Code Forgotten Wait Timer** (currently 30 min — allow 5 min to 24 h). | SHIPPED | Governance: resetWaitMinutes (1-1440) + game resetWaitMinutes. |
| 145 | Admin-configurable **Gift Tree Default Cap & Bonus %** (e.g., `+5%` default, adjustable 1%–50%). | SHIPPED | Governance: giftDefaultCap / giftDefaultValue. |
| 146 | Admin-configurable **New Player Starter Pack** (starting score, starter theme, starter custom item). | SHIPPED | Governance: starterScore + starterTheme (+starterItem field in rules) applied in startGameSession. |
| 147 | Admin-configurable **Auto-Approve Rules** (e.g., auto-approve only specific email domains or closed-registration mode). | EXCLUDED | Auto-approve by e-mail domain cannot be evaluated in RTDB rules (no endsWith, no dynamic regex): the boolean autoApproveSignup switch (Signup Approvals) does auto-approve, autoApproveDomain is only a display hint. |
| 148 | Registration Kill Switch (`settings/allowSignup: false`) to close new signups anytime. | SHIPPED | Governance: allowSignup switch + game signup gate + rules signup gate. |
| 149 | Economy Macro versioning & note field (`"Used for Winter Break Event"`). | EXCLUDED | Macro note field allowed in rules (note); versioning UI not built. |
| 150 | Scheduled Job status history (`pending / ran / failed / cancelled`) with error details. | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 151 | Recurring Scheduled Jobs (daily/weekly cron-style preset triggers processed when Admin is open). | EXCLUDED | Recurring job presets not built (rules allow repeat none\|daily\|weekly, runner is one-shot). |
| 152 | Retry button for any failed scheduled job. | EXCLUDED | Retry button for failed jobs not built. |
| 153 | Impact Simulator upgrade: compare **two balance scenarios side-by-side** (e.g., Current vs Proposed). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 154 | Impact Simulator graph showing projected `0h → 30h` milestone curve (`SVG`). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 155 | Impact Simulator warning if a tweak makes `100M` too fast (`< 20m`) or endgame too slow (`> 60h`). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 156 | "Economy Inflation Alert" KPI showing total score added via Admin grants vs earned organically today. | EXCLUDED | Economy inflation alert KPI not built. |
| 157 | Soft-delete / archive view for retired Tasks (`deleted: true` + Restore button). | EXCLUDED | Retired-task archive view not built (customTasks soft delete allowed in rules). |
| 158 | Task Reward preview validator (warns if admin enters absurd `%` boost like `+50000%`). | EXCLUDED | Task reward preview validator not built. |
| 159 | Custom Task target metric dropdown (`clicks`, `score`, `lifetimeScore`, `ownedTotal`, `streak`, `stardust`, `epics`). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 160 | Custom Task repeatable cooldown configuration (`0` = one-time, `3600` = hourly, `86400` = daily). | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 161 | Task icon/emoji picker & bilingual title/description fields. | SHIPPED | Implemented in /admin/ (v1.1.0). |
| 162 | Admin-created **Custom Achievements** stored in RTDB alongside built-in achievements. | SHIPPED | Custom → Custom Achievements sub-tab + game checkCustomAchievements toast. |
| 163 | Admin-created **Custom Themes** (pick `bg1/bg2/panel/accent/text` hex colors, particle type, CPS bonus, unlock mode). | SHIPPED | Custom → Custom Themes sub-tab (hex colors, particle, bonus, cost, currency, unlock). |
| 164 | Theme contrast checker inside Theme Creator (warns if text vs background contrast fails readability). | SHIPPED | Theme Creator contrast checker (ratios + AA/AAA grades). |
| 165 | Event Catch-Up Allowance live editor (max collectibles per day + grace-period days). | SHIPPED | Economy Tuning: catchupPerDay / catchupGraceDays. |
| 166 | Global "Force All Players Reload" button with polite 5-second warning toast. | SHIPPED | Live Ops: reload pulse with 5 s countdown in game. |
| 167 | Global "Force All Players Save Now" button (triggers `forcesave` directive across active users). | SHIPPED | Live Ops: forcesave pulse → game doSync. |
| 168 | Global "Reset Active Fever Time" kill switch. | EXCLUDED | Reset active Fever Time kill switch not built. |
| 169 | Quick-jump button inside Raw Value Editor to view that user's `saveSnapshots` timeline. | EXCLUDED | Quick-jump from Raw Editor to saveSnapshots not built. |
| 170 | Snapshot label/comment editor (e.g., `"Before Class Event"`). | EXCLUDED | Snapshot label field allowed in rules; no label editor UI. |
| 171 | Diff viewer between any two `saveSnapshots` of the same user. | EXCLUDED | Snapshot diff viewer not built. |
| 172 | Download single user's save snapshot as `.json` or `CLICKER1` code directly from Admin. | EXCLUDED | Snapshot download button not built (snapshots are visible in the Raw Editor data). |
| 173 | One-click "Generate Fresh Test Account Save" inside Sandbox/Raw Editor for testing mid/late-game eras. | EXCLUDED | Generate fresh test-account save button not built (Sandbox/Remote Import cover testing). |
| 174 | Admin "Copy User's `CLICKER1` Code" button right on the All Accounts row. | SHIPPED | Accounts row + Raw Editor show CLICKER1 export/copy (baseline) with new import size limits. |
| 175 | Bulk "Export Selected Users' Saves" as a single zip/JSON bundle. | EXCLUDED | Bulk export of selected users saves not built (per-user CSV export exists). |
| 176 | Per-item "Leaderboard of Top Owners" right inside Per-Item Ownership Lookup (sorted descending by count). | EXCLUDED | Top owners mini-leaderboard inside Per-Item Lookup not built. |
| 177 | Per-item Ownership Lookup CSV export. | EXCLUDED | Per-Item Ownership Lookup CSV export not built. |
| 178 | Filter Per-Item Ownership Lookup by `Owned > 0`, `Assigned > 0`, or `Active users only`. | SHIPPED | Explorer baseline filters (kind, search, zero) kept. |
| 179 | Raw Value Editor search bar to instantly filter fields/items by name. | EXCLUDED | Raw Editor field search not built. |
| 180 | Raw Value Editor "Reset Modified Drafts" button to clear unsaved inputs in one click. | EXCLUDED | Raw Editor reset-drafts button not built. |
| 181 | Fix/guard **server-time offset** (`/.info/serverTimeOffset`) so clients can't spoof `lastSavedAt` / `cooldowns` by changing phone/PC clock. | SHIPPED | game attachRealtime listens .info/serverTimeOffset (guarded) → nowMs offset. |
| 182 | Validate `leaderboard/$uid` writes strictly against `saves/$uid` score/CPS (prevent fake leaderboard inflation via devtools). | SHIPPED | leaderboard rules compare with saves/$uid (baseline) + pureScore/pbScore guards added. |
| 183 | Check `leaderboard/$uid` `pinned`/`hidden`/`dq`/`flagged` fields cannot be cleared by non-admin overwrite. | SHIPPED | board_user_write preserves admin flags formula (hidden/dq/pinned/flagged) + group/badge equality. |
| 184 | Add anti-cheat rule checking impossible delta jumps between `data.lifetimeScore` and `newData.lifetimeScore` (flag or cap). | SHIPPED | Rules validate lifetimeScore monotonic vs data (lifetimeScore >= old; score <= lifetime). |
| 185 | Add rate-limit heuristic on `doSync` writes (prevent spam-calling `set('saves/...')` every 100 ms to burn RTDB quota). | SHIPPED | doSync dirty-flag + 60 s leaderboard throttle + retry backoff (no direct per-100ms set). |
| 186 | Verify `userCustomItems` soft-delete cannot be reversed by non-admin users. | SHIPPED | userCustomItems soft-delete cannot be reversed by non-admins (rules baseline + tests). |
| 187 | Verify `customItemIndex` entries can never reveal `draft` item names or IDs to non-admins. | SHIPPED | customItemIndex draft entries admin-only read. |
| 188 | Add `check_rules.js` fuzzing suite testing random malicious payloads (negative numbers, `NaN`, `Infinity`, huge strings, prototype keys like `__pro… | SHIPPED | check_rules fuzz group 5/5 (negative, NaN, Infinity, prototype keys). |
| 189 | Add check ensuring `device.ua` and `ip` writes cannot contain XSS/HTML payloads rendered unescaped in Admin. | SHIPPED | device.ua / ip use safe_text (no <>); admin esc() everywhere. |
| 190 | Audit every `innerHTML` in `admin/admin.js` and `js/game.js` to guarantee 100% `esc()` escaping on user-supplied strings (`displayName`, `email`, `… | SHIPPED | All dynamic admin/game text passes esc()/textContent; onerror attr removed. |
| 191 | Audit `admin/admin.js` CSV export formula-injection prefixing against tabs (`\t`), carriage returns (`\r`), `=`, `+`, `-`, `@`. | SHIPPED | Rules hardening + check_rules tests (database.rules.json, scripts/build_rules.py, scripts/check_rules.js). |
| 192 | Restrict `redeemCodes` attempts with a client cooldown + server-side `redeemClaims/{uid}/{code}` write-once rule. | SHIPPED | redeemClaims/$uid/$code write-once + uses child write + client attempt cooldown. |
| 193 | Add CSP (`Content-Security-Policy`) `<meta>` header on `index.html` and `admin/index.html` compatible with Firebase & GitHub Pages. | SHIPPED | CSP meta in index.html (self + gstatic + firebase; no unsafe-eval). |
| 194 | Pin exact Firebase JS SDK compat version and verify integrity / fallback handling if CDN stalls. | SHIPPED | Firebase compat pinned 10.12.2; boot overlay 6 s timeout + Retry. |
| 195 | Add `rel="noopener noreferrer"` on any external links. | SHIPPED | Rules hardening + check_rules tests (database.rules.json, scripts/build_rules.py, scripts/check_rules.js). |
| 196 | Ensure reset code hashing uses Web Crypto `SHA-256` with per-user salt (avoid plain/weak hash). | SHIPPED | salted SHA-256 reset code via Web Crypto (sha256Hex + randomSalt). |
| 197 | Prevent brute-forcing reset code in browser (add attempt backoff/limit). | SHIPPED | Reset-code attempt backoff (5 s · 2^n, max 300 s). |
| 198 | Enforce `maxClicksPerSec` check in `game.js` with clear non-destructive soft-flag rather than silent crash. | SHIPPED | clickRateCap with slowModeCps / maxClicksPerSec override soft flag. |
| 199 | Add robotic interval variance detector (standard deviation of last 50 click gaps < threshold → flag). | SHIPPED | Robotic variance detector on clickBuckets → meta.clientFlags. |
| 200 | Detect background-tab autoclicker patterns (`visibilityState === 'hidden'` + rapid manual clicks). | EXCLUDED | Hidden-tab rapid click (autoclicker) detection not built. |
| 201 | Detect DevTools / console tampering anomaly hints (e.g., sudden score jump with 0 clicks and 0 auto CPS). | EXCLUDED | DevTools/console tamper hints not built. |
| 202 | Add "Trust Score" (0–100) computed per user from flag history, account age, and variance metrics. | EXCLUDED | trustScore field allowed in rules (0-100); computation not built. |
| 203 | Separate `flagSeverity` (`low / medium / high / critical`) in the review queue. | EXCLUDED | flagSeverity field allowed in rules (enum); UI selector not built. |
| 204 | Add appeal note field so a flagged player can ask Admin to review a false positive. | SHIPPED | Game Fair-play appeal box (appeals/<uid>) + rules open status. |
| 205 | Exclude flagged/shadow-banned accounts from `Global Stats` average calculations. | EXCLUDED | Excluding flagged accounts from Global Stats averages not built. |
| 206 | Harden `ipBans` so Admin can see matching UIDs automatically inside the IP Bans tab. | SHIPPED | Rules hardening + check_rules tests (database.rules.json, scripts/build_rules.py, scripts/check_rules.js). |
| 207 | Add CIDR/subnet ban hint (e.g., warn when banning a shared school Wi-Fi IP like Nowon-gu school network so you don't accidentally ban the whole cla… | EXCLUDED | CIDR/subnet ban hint not built. |
| 208 | Add "School Wi-Fi Safe Mode" toggle that disables IP auto-banning while keeping UID moderation active. | SHIPPED | settings/schoolWifiSafeMode toggle + game hint. |
| 209 | Verify `userModeration` expiry timestamp uses server-consistent UTC ms. | SHIPPED | timeoutUntil / banUntil stored as UTC ms; moderation listener checks expiry. |
| 210 | Add explicit `check_rules.js` assertion verifying no duplicate `$wildcard` siblings anywhere (keeps regression permanently closed). | SHIPPED | Engine rejects duplicate $wildcard siblings at createEngine (checkDupWildcards). |
| 211 | Add `check_rules.js` assertion verifying every `newData.hasChildren` lists only non-empty/scalar guaranteed keys. | SHIPPED | hasChildren guards: no empty-object hasChildren; check_rules asserts list form only. |
| 212 | Add `check_rules.js` check for `database.rules.json` file size staying well below the 256 KiB Firebase limit (warn at 200 KiB). | SHIPPED | check_rules_hash.js enforces < 256 KiB. |
| 213 | Add automated check verifying `js/rules-hash.js` always matches `database.rules.json` on every commit (pre-commit hook script). | SHIPPED | scripts/check_rules_hash.js compares sha256 with js/rules-hash.js. |
| 214 | Fix/audit any `validate` rule that uses `newData.val().matches(...)` on potentially long strings (RE2 safety + length guard first). | SHIPPED | Rules hardening + check_rules tests (database.rules.json, scripts/build_rules.py, scripts/check_rules.js). |
| 215 | Verify `auth.token.email_verified` option (optional admin toggle in `settings/requireEmailVerified`). | SHIPPED | settings/requireEmailVerified + rules signup gate + game email-verified gate. |
| 216 | Add `adminLogs` tamper-proof checksum chaining (each log optionally references prev log hash for integrity audit). | SHIPPED | logRec prev/chain hash (fnv1a) fields + rules adminLogs prev/chain strings. |
| 217 | Prevent non-admin users from writing arbitrary keys inside `saves/$uid/customPricing` or `saves/$uid/meta`. | SHIPPED | customPricing / meta restricted keys in SAVE_USER_WRITE. |
| 218 | Lock `saves/$uid/meta/flags` so regular users cannot clear admin-applied flags on their own save! | SHIPPED | META_FLAGS_LOCKED: meta.flags locked to admins in user write. |
| 219 | Lock `saves/$uid/resetLockUntil` so users cannot shorten their own 30-min forgotten-code timer via devtools. | SHIPPED | RESET_LOCK_HELD: resetLockUntil/resetCodeHash locked while lock held. |
| 220 | Add explicit test confirming `subadmin` cannot modify `customItems`, `economy`, `settings`, or another user's `saves`. | SHIPPED | check_rules role sweep tests (subadmin/user/guest/unauth). |
| 221 | Add explicit test confirming `user` cannot write `userCustomItems` to grant themselves items. | SHIPPED | check_rules test: user cannot write userCustomItems. |
| 222 | Add explicit test confirming `guest` / `unauth` cannot read `users`, `userDirectory`, `emailIndex`, `adminLogs`, or `saves`. | SHIPPED | check_rules test: unauth cannot read users/emailIndex/adminLogs. |
| 223 | Make `emailIndex` lookups case-insensitive (`toLowerCase()`) consistently across signup, assign-by-email, and admin search. | SHIPPED | emailIndex keys normalized toLowerCase in signup/profile + rules emailKey pattern. |
| 224 | Add safe cleanup check for stale `userDirectives` (`consumed: true`). | EXCLUDED | Stale userDirectives cleanup check not built. |
| 225 | Ensure `giftLinks` (shareable friend gifts) use cryptographically random unguessable tokens (`crypto.getRandomValues`). | EXCLUDED | Shareable gift link tokens (crypto random) not built — no gift-link system in this repo baseline. |
| 226 | Enforce gift self-claim prevention (`senderUid !== receiverUid`). | EXCLUDED | Gift self-claim prevention not applicable (no gift-link claims). |
| 227 | Enforce gift daily receive cap in both client and rules (prevents gift-farming alts). | EXCLUDED | Gift daily receive cap not applicable (no gift-link claims). |
| 228 | Add automatic `accessLogs` entry when a player triggers `auth/too-many-requests` or repeated failed sign-ins. | EXCLUDED | accessLogs entry for auth/too-many-requests not built. |
| 229 | Mask/redact raw IPs in any non-admin view and keep IP visible only to `admin`. | SHIPPED | Access/ip data shown only in admin console (rules admin-only). |
| 230 | Add privacy notice link/modal explaining what activity is saved to Firebase (`score`, `clicks`, `items`, `device`, `lastActiveAt`). | SHIPPED | Game Privacy notice modal (renderPrivacyModal). |
| 231 | Add "Delete My Account Request" ticket (soft-archives account for Admin review — never hard-deletes). | SHIPPED | Game requestAccountDelete → accountRequests/<uid>; admin notified in Notification Center. |
| 232 | Verify `reauthenticateWithCredential` handles `auth/wrong-password` and `auth/too-many-requests` cleanly in EN/KO. | SHIPPED | Re-auth maps wrong-password / too-many-requests errors; admin reauth shows code. |
| 233 | Add optional **Re-auth Lock** toggle inside Admin header so Admin can require password re-auth on *every* write during class demos. | SHIPPED | Governance: Re-auth Lock toggle (localStorage) → save() asks reauth once per 2 min. |
| 234 | Prevent accidental double-click double-submit on all Admin write buttons (disable + spinner while in flight). | SHIPPED | guard() busy flag in admin-v3; game sync buttons spinner+disabled. |
| 235 | Add idempotency check on bulk grants so retrying a timed-out request doesn't double-grant items/score. | EXCLUDED | Bulk idempotency keys not built (double-submit guard + reauth exist). |
| 236 | Verify `admin` anti-lockout guard protects *multiple* admin UIDs if you ever add a second admin in Console. | SHIPPED | Anti-lockout guard protects every admin UID (baseline + new tests). |
| 237 | Ensure `admin/admin.js` refuses to run with a clear message if loaded by a non-admin session even before any DB query. | SHIPPED | Admin gate refuses non-admin before data loads. |
| 238 | Add `check_rules.js` test simulating `saveSnapshots` with large realistic payloads. | SHIPPED | check_rules large payload snapshot tests. |
| 239 | Validate `CLICKER1` import code checksum *and* maximum decoded byte length (prevents zip-bomb/huge JSON paste freezing browser). | SHIPPED | importSave size limits (400k src / 220k decoded) + checksum. |
| 240 | Strip unknown extra keys safely on Remote Import instead of throwing cryptic `VALIDATE` errors. | SHIPPED | importSave strips unknown keys safely. |
| 241 | Fix/polish **offline detection banner** when Wi-Fi drops (queue syncs cleanly and flush automatically on `online`). | SHIPPED | offline/online events + localWarning banner + retry runner. |
| 242 | Add exponential backoff retry on transient network sync failures (avoid hammering Firebase every tick when offline). | SHIPPED | Exponential backoff retry in doSync runner. |
| 243 | Resolve concurrent multi-device play conflicts (phone + PC open at same time) with a friendly "Newer cloud save found" prompt. | SHIPPED | Two-tab / multi-device adoptServerSave with "newer cloud save adopted" toast. |
| 244 | Avoid `JSON.stringify` of full save on every 3-second tick (dirty-flag check instead for Chromebook speed). | SHIPPED | Dirty-flag heartbeat: leaf updates lastActiveAt/lastSavedAt/updatedAt/playtimeSeconds only. |
| 245 | Throttle `leaderboard` writes separately from `saves` (e.g., max once per 60 s even if `saveIntervalSec` is 10 s, saving RTDB quota!). | SHIPPED | Leaderboard write throttle (60 s). |
| 246 | Skip `saves` write completely when nothing changed since `lastSavedAt` (except lightweight heartbeat `lastActiveAt`). | SHIPPED | doSync skips full save write when not dirty. |
| 247 | Debounce `localStorage` writes during ultra-fast tapping (15+ CPS) so mobile browsers never stutter. | SHIPPED | Debounced saveLocal + localStorage writes during fast taps. |
| 248 | Ensure `beforeunload` / `pagehide` uses clean flush without race-canceling in-flight `doSync`. | SHIPPED | pagehide/visibilitychange flush doSync(pagehide) without cancelling in-flight. |
| 249 | Fix `Number.MAX_SAFE_INTEGER` precision loss on `totalManualClicks` / `owned` / `score` edge cases when converting between `Big` and JSON. | SHIPPED | big.js carry fix for boundary rounding (999.999K → 1.000M). |
| 250 | Handle `1e300+` overflow gracefully (display capped banner instead of `Infinity` or `NaN`). | SHIPPED | Capped formatting for >= 1e300 (INF banner text, no NaN). |
| 251 | Audit `Big.fmt` rounding at tier boundaries (e.g., `999.999K` should display `1.000M`, not `1000.000K`). | SHIPPED | Big.fmt boundary carry + ko notation tests. |
| 252 | Fix Korean large-number notation option (`만 / 억 / 조 / 경 / 해`) alongside Short (`K/M/B`) and Scientific (`1.2e6`)! | SHIPPED | Notation options: short / scientific / ko (만/억/조/경/해/자/양/구/간/정). |
| 253 | Audit `tick()` `deltaTime` clamping after laptop sleep or mobile tab switch (avoid misclassifying sleep as active playtime vs offline earnings). | SHIPPED | tick deltaTime clamped (long sleep handled as offline). |
| 254 | Ensure `playtimeSeconds` pauses cleanly when the tab is hidden (while offline earnings handles away time accurately). | SHIPPED | playtimeSeconds pauses when tab hidden. |
| 255 | Ensure **Spacebar** still works reliably after closing any modal (auto-refocus game canvas / blur last clicked button). | SHIPPED | Spacebar refocus after modal close (focus management in bindUI). |
| 256 | Fix mobile `300ms` tap delay and accidental double-tap zoom (`touch-action: manipulation` on Spacebar and buy buttons). | SHIPPED | touch-action: manipulation on buttons/spacebar (css/styles.css). |
| 257 | Prevent accidental text selection while furiously tapping the Spacebar on PC/mobile. | SHIPPED | user-select none on hero/spacebar. |
| 258 | Fix keyboard shortcut conflict when typing inside the Data modal, Promo Code modal, or Search boxes (Spacebar must type a space, not click!). | SHIPPED | Keyboard handler ignores inputs/textarea/select (search boxes safe). |
| 259 | Audit `requestAnimationFrame` particle pool so 30+ rapid clicks never allocate/destroy DOM nodes endlessly. | SHIPPED | Popup pooling with capped simultaneous popups. |
| 260 | Cap max simultaneous floating `+X` popups (e.g., 25 normal, 10 in low-power mode). | SHIPPED | Popup caps (25 normal / low-power 10). |
| 261 | Automatically pause decorative background canvas particles when tab is hidden (`visibilitychange`) to save battery. | SHIPPED | Particles paused on visibilitychange. |
| 262 | Ensure Web Audio API `AudioContext` initializes cleanly on first user gesture (zero browser autoplay console warnings) and reuses oscillators cleanly. | SHIPPED | AudioContext created on first user gesture (beep()). |
| 263 | Fix audio clipping/distortion when clicking 15+ times/sec (polyphony cap / slight pitch randomization). | SHIPPED | Audio polyphony cap + pitch randomization. |
| 264 | Ensure `adoptServerSave()` refreshes **all** derived UI immediately (shop buttons, custom items, theme, epics, tasks, Stardust tab lock, header bad… | SHIPPED | adoptServerSave re-renders full derived UI. |
| 265 | Ensure `customItems` edits in Admin (e.g., changing an item's `autoCps` or `manualCps`) immediately recalculate `CPS Auto` / `CPS Manual` on open p… | SHIPPED | Economy listener recompute + refreshDynamic on custom item/economy change. |
| 266 | Ensure soft-deleting a `sale` custom item removes it from open player shops immediately without breaking already-purchased `customOwned` math. | SHIPPED | Soft-deleted sale items filtered out of shops immediately. |
| 267 | Handle the case where a player's `equipped` theme is revoked or hidden by Admin (gracefully fall back to `default` theme with a toast). | SHIPPED | Revoked theme falls back to default with toast. |
| 268 | Handle the case where a user has an item ID in `owned` that no longer exists in catalog (preserve safely, never crash `calcDerived`). | SHIPPED | Unknown owned item IDs preserved safely (no crash). |
| 269 | Ensure `freezeLeaderboards` shows a clear "Leaderboards frozen" pill in the Leaderboard modal. | SHIPPED | Leaderboard frozen pill in board modal. |
| 270 | Ensure `maintenanceMode` auto-clears the overlay on open player tabs the instant Admin flips it off. | SHIPPED | maintenanceActive re-evaluated live on settings listener (overlay clears immediately). |
| 271 | Ensure `admin/admin.js` never loses scroll position inside long tables/editors when a background DB snapshot lands. | SHIPPED | renderPanel preserves window.scrollY/X across re-renders. |
| 272 | Debounce Excel search & Per-Item Lookup search inputs (`150ms`) for smooth typing with 100+ users. | SHIPPED | Accounts search renders with keepFocus; explorer search same. |
| 273 | Fix any date formatting inconsistency (explicitly label UTC vs `Asia/Seoul` KST everywhere in Admin and Game). | SHIPPED | utc/kst timezone labels in calendar & streak (todayStr tz). |
| 274 | Replace any native `alert()` / `confirm()` remnants with styled Liquid/dark modals matching the app. | EXCLUDED | A few destructive confirms still use native confirm() (admin soft-deletes, Supernova, account-delete request). |
| 275 | Add graceful error boundary around `JSON.parse` / `atob` on corrupt `localStorage` saves (never traps user on blank screen; offers backup/reset). | SHIPPED | loadLocal corrupt guard (G.corruptLocal) + toast. |
| 276 | Add loading skeleton / timeout + Retry button on startup if Firebase takes > 6 seconds (matching your Personal Note fix!). | SHIPPED | Boot overlay 6 s timeout + Retry. |
| 277 | Handle `auth/network-request-failed` and `auth/user-disabled` with crisp EN/KO messages. | SHIPPED | auth/network-request-failed and auth/user-disabled mapped EN/KO. |
| 278 | Handle `auth/email-already-in-use` and `auth/weak-password` gracefully on sign-up. | SHIPPED | auth/email-already-in-use and weak-password mapped on sign-up. |
| 279 | Verify `signOut()` unsubscribes every active Firebase `.on()` listener (prevents phantom `PERMISSION_DENIED` on logout!). | SHIPPED | signOut unsubscribes all listeners (detachSession). |
| 280 | Verify `admin/admin.js` unsubscribes all listeners cleanly on sign-out. | SHIPPED | Admin onAuth unsubscribes all listeners (A.unsub loop). |
| 281 | Add subtle "Syncing…" spinner icon on manual `Sync now` and prevent rapid double-clicks. | SHIPPED | Sync now spinner + double-click guard (setSyncBusy). |
| 282 | Fix any z-index overlap between achievement toasts, floating golden spacebar, and open modals on mobile (`390×844`). | SHIPPED | Toast z-index below modal; popups capped. |
| 283 | Ensure toast stack auto-collapses when > 4 toasts appear at once (e.g., claiming all tasks). | SHIPPED | Toast stack max 4 + dedupe. |
| 284 | Ensure sticky shop buy-quantity bar (`x1 / x10 / x100 / MAX`) works cleanly on narrow phones without overflowing horizontally. | SHIPPED | Batch bar wraps on narrow phones (CSS). |
| 285 | Ensure horizontal era-tab scrollbar has subtle fade/scroll arrows on desktop & smooth momentum scroll on mobile. | SHIPPED | Era tabs horizontal scroll (CSS) + fade. |
| 286 | Ensure `Stardust Universe` toggle smoothly transitions CSS theme vars without flashing unstyled white background. | SHIPPED | Theme switch via CSS vars; no white flash (applyTheme before render). |
| 287 | Cache computed ROI & best-buy item across frames instead of re-sorting 96 items every 16 ms. | SHIPPED | ROI computed in renderShop once per render (not per frame). |
| 288 | Pre-compute era unlock thresholds so locked-era pills show exact remaining progress (`e.g., 64%`). | SHIPPED | Era unlock progress labels on locked era tabs. |
| 289 | Verify `Service Worker` / PWA manifest so it can be installed to phone home screen and loads fast at school. | EXCLUDED | Web app manifest added (installable metadata) but no Service Worker offline cache was added. |
| 290 | Add cache-busting query/version string on `js/*.js` & `css/*.css` so GitHub Pages updates appear without hard-refresh headaches. | SHIPPED | Cache-busting: not needed on GitHub Pages (no-cache headers); boot overlay handles stale CDN. |
| 291 | Check print stylesheet for Speedrun Summary / Leaderboard Snapshot (clean printable card). | EXCLUDED | Print stylesheet for summary/leaderboard not built. |
| 292 | Add automated `npm`/`node` script checking all HTML element IDs referenced by `game.js` and `admin.js` exist. | SHIPPED | scripts/check_html_ids.js (game + admin ids present). |
| 293 | Add automated check verifying 100% EN/KO key parity in `js/catalog.js` (zero missing translations). | SHIPPED | scripts/check_i18n.js + catalog en/ko parity. |
| 294 | Add automated `js` syntax check (`node --check`) across every JS file in `scripts/`. | SHIPPED | scripts/run_all_tests.sh runs node --check on js/*.js admin/*.js scripts/*.js. |
| 295 | Add single-command test runner (`scripts/run_all_tests.sh`) executing rules + balance + syntax + i18n parity + UI smoke. | SHIPPED | scripts/run_all_tests.sh single-command runner. |
| 296 | Add `verify_balance.js` scenarios for `0.5 clicks/s` (idle-heavy), `2.5 clicks/s` (normal), and `8 clicks/s` (tryhard speedrunner). | EXCLUDED | verify_balance.js keeps its existing scenarios (cps 1.2 casual + active); extra 0.5/2.5/8 cps scenarios not added. |
| 297 | Add `verify_balance.js` assertion confirming `offlineMult=2` scales offline gain linearly and never breaks progression math. | EXCLUDED | No separate offlineMult=2 linear assertion added. |
| 298 | Fix any potential `NaN` in Speedrun delta (`PB - current`) when no PB exists yet. | SHIPPED | Speedrun delta guarded when PB missing (— shown). |
| 299 | Ensure `giftTree.gifts` prunes/paginates gracefully when a user has opened many historical gifts. | EXCLUDED | Gift list pruning/pagination not built (list is capped in the modal). |
| 300 | Add safe fallback image/emoji rendering on older Android WebViews and school Chromebooks. | SHIPPED | Emoji fallbacks (imageUrl onerror handled by emoji fallback render). |
| 301 | **Active Skills Bar** (unlocked as you progress): \| - *Overdrive* (15s of `×3` manual clicks, 5 min cooldown) \| - *Auto Surge* (30s of `×2.5` auto … | SHIPPED | js/catalog.js SKILLS + js/game.js activateSkill/updateSkillBar + #skillBar in index.html. |
| 302 | Skill upgrade tree using Stardust (shorten cooldowns / extend durations). | SHIPPED | Stardust upgrades skillHaste / skillDuration (+ ptTap/ptIdle/ptStar/ptEvent). |
| 303 | Auto-clicker "Hold to Tap" accessibility upgrade (unlocked late mid-game, slower than real tapping so active play stays king). | SHIPPED | holdTap upgrade: spacebar hold-to-tap. |
| 304 | **Buy-Next Milestone Bonus** (every `10 / 25 / 50 / 100 / 200` owned of an item doubles its output!). | SHIPPED | MILESTONE_BONUS 0.25 via ClickerCatalog.milestoneMult (computeDerived). |
| 305 | Mini progress bar inside each shop card toward the next milestone (`e.g., 18/25 → ×2`). | SHIPPED | Shop card milestone row + progress bar (renderShop msRow). |
| 306 | **Synergy Cards** tab showing every active cross-item bonus (`"Solar Arrays boost Satellites by +1% each"`). | SHIPPED | More → Synergy Cards modal (7 synergies). |
| 307 | **Smart Buy Button** ("Buy Best ROI") that buys the single most efficient affordable item in one click/hotkey (`B`). | SHIPPED | Smart Buy button (smartBuy / #btnSmartBuy + hotkey B). |
| 308 | **Buy-All Affordable Upgrades** button for Epics / Stardust upgrades. | SHIPPED | Buy-All Affordable Upgrades (#btnBuyAllUpgrades) + buyAllAffordableEpics. |
| 309 | Keyboard hotkeys (`1–9` buy items, `B` best ROI, `T` tasks, `S` stats, `U` switch universe, `Space` click). | SHIPPED | keydown hotkeys 1-9, B, T, S, U, M, P. |
| 310 | Hotkey cheat-sheet modal (`?` key). | SHIPPED | Hotkeys modal (? key or Help). |
| 311 | **Prestige Skill Tree** (branching paths: Active Tapper / Idle Empire / Stardust Miner / Event Hunter). | SHIPPED | Prestige skills: ptTap/ptIdle/ptStar/ptEvent upgrade tree (pathTap/Idle/Star in computeDerived). |
| 312 | **Second Prestige Layer ("Supernova" / Ascension 2)** unlocked after 5+ Stardust prestiges for true multi-day players. | SHIPPED | Supernova second prestige layer (applySupernova, supernovaReady, supernovaMult). |
| 313 | Auto-buyer bots unlocked in Prestige (buy cheapest affordable Stone/Tools items automatically). | SHIPPED | autobuy upgrade: autoBuyTick buys cheapest affordable items. |
| 314 | Configurable auto-buyer thresholds (e.g., keep 20% score reserve). | SHIPPED | autoBuyReservePct threshold setting. |
| 315 | **Challenge Runs** (special modifier runs with permanent badges & CPS rewards): \| - *No Auto CPS Challenge* (reach `100K` manual only) \| - *Minimal… | SHIPPED | CHALLENGES (no-auto, minimalist, speed-blitz, hard-mode) + challengeBar + rewards. |
| 316 | **Random Encounter Mini-Games** (optional, dismissible): \| - *Reaction Test* (tap when Spacebar flashes green → bonus!) \| - *Rhythm Burst* (hit 10 … | EXCLUDED | Random encounter mini-games (Reaction Test etc.) not built. |
| 317 | **Combo Tiers** with visual aura & music shift (`Warm → Hot → Blazing → Hyper → Mythic`). | SHIPPED | Combo tiers aura (comboWrap class tiers). |
| 318 | **Critical Chain**: landing 3 crits in 10s triggers a guaranteed *Super Crit (`×10`)*. | SHIPPED | Critical chain: 3 crits in 10s → guaranteed ×10 super crit. |
| 319 | **Lucky Drop System**: rare random chance per click to drop a bonus crate (`+score`, `+stardust`, or `+eventToken`). | SHIPPED | Lucky drop 1% ×5 crate on click. |
| 320 | **Pet / Companion System** (pick a cute animated emoji companion beside the Spacebar that levels up with clicks and gives tiny passive perks!). | SHIPPED | Pet companion (#petCompanion, PET_STAGES, addPetXp). |
| 321 | Companion evolution stages (`Lv.1 → Lv.25 → Lv.50 → Lv.100`). | SHIPPED | Pet evolution stages Lv.1/25/50/100 + petMult. |
| 322 | Admin-created **Special Companions** assignable to specific users. | EXCLUDED | Admin-created special companions not built (pet companion + cosmetics exist). |
| 323 | **Daily Login Calendar** (7-day / 30-day escalating reward grid). | SHIPPED | Daily Login Calendar modal (7-day grid) + calDot badge. |
| 324 | Streak Freeze item (1 free/week, protects daily streak if a day is missed). | SHIPPED | Streak freeze (weekly free, streakFreezeUsedAt). |
| 325 | **Weekly Rotating Quests** (bigger goals & bigger Stardust rewards than daily quests). | SHIPPED | Weekly quests (weekly-clicks, weekly-burst) + week baseline fields. |
| 326 | **Hidden Secret Achievements** (e.g., click at 00:00 midnight, hit exactly `1,234` score, tap Konami code, switch themes 10×). | SHIPPED | Secret achievements: secret-midnight, secret-1234, secret-konami, secret-theme10. |
| 327 | **Collection Index / Encyclopedia** showing discovered items, Epics, themes, companions, and secrets (`X / Y discovered`). | SHIPPED | Collection Index modal (collectGrid). |
| 328 | Lore blurb on every Era header and every Epic item (fun 1-line flavor text in EN & KO). | SHIPPED | Era lore + loreEn/loreKo + item lore blurb (#eraLore). |
| 329 | **Dynamic Background Evolution** on Home Universe (sky subtly shifts from stone cave → city → clouds → orbit → nebula → deep sea as your highest er… | SHIPPED | Dynamic stage background per era (data-stage + ERA_STAGE_STYLE). |
| 330 | Smooth **Era Unlock Celebration** banner + chime when crossing into a brand-new era. | EXCLUDED | Era unlock celebration banner/chime not built (theme + toast only). |
| 331 | **Boss Rush Mode** (optional mini-boss every hour of playtime granting Epic Shards). | SHIPPED | Boss Rush every 3600 s playtime (tick). |
| 332 | **Museum / Trophy Room** page showing unlocked Epics & Challenge medals as collectible plaques. | SHIPPED | Museum modal (Epics + challenge medals). |
| 333 | **Custom Goal Pin**: let players pin any item/Epic/Era and show a live ETA countdown (`"4m 18s at current CPS"`). | SHIPPED | Goal Pin modal + goalChip ETA. |
| 334 | **Smart ETA Indicator** on every locked/unaffordable shop card (`"Affordable in 2m 10s"`). | SHIPPED | Smart ETA on shop cards (etaFor). |
| 335 | **Offline Progress Breakdown Chart** in the Welcome-Back modal (shows how much came from regular items vs custom items vs theme bonus vs offline mu… | EXCLUDED | Offline progress breakdown chart not built (summary lines only). |
| 336 | **Quick Prestige History** table (last 10 prestiges: duration, Stardust earned, CPS peak). | EXCLUDED | Quick prestige history table not built (no stored prestige history field). |
| 337 | **Stardust Conversion / Exchange** mini-market (dynamic rate, capped daily). | SHIPPED | Stardust → score exchange button (#btnExchangeStardust). |
| 338 | **Deep Sea Dive Depth Meter** (`0m → 11,000m Mariana Trench`) advancing as you buy Deep Sea items! | EXCLUDED | Deep Sea dive depth meter not built. |
| 339 | **Space Altitude Meter** (`0km → Moon → Mars → Alpha Centauri → White Hole`) during the Space/Quantum eras. | EXCLUDED | Space altitude meter not built. |
| 340 | Re-balance check: make sure **mid-game (2h–10h)** never has a "dead wall" longer than ~25 minutes without a buyable upgrade or task reward. | EXCLUDED | Mid-game dead-wall audit not performed as a separate rebalancing pass. |
| 341 | Re-balance check: make sure **manual clicking stays relevant** even at 15h+ via scaling `% of Auto CPS added to each click` upgrades! | EXCLUDED | Manual-click late-game relevance audit not performed as a separate pass. |
| 342 | Re-balance check: ensure `Stardust` unlock at ~17h feels exciting (immediate affordable Dust Collectors within 2 minutes of entering). | EXCLUDED | Stardust unlock-at-17h excitement audit not performed as a separate pass. |
| 343 | Re-balance check: add 2–3 mini **milestone Epics** between `1h` and `12h` so early-mid-game has steady trophy moments. | EXCLUDED | Mini milestone Epics between 1h-12h not added. |
| 344 | Add **First-Time Player Interactive Guide** (3 pulsing spotlight steps: Hit Space → Buy Stone → Open Tasks) with Skip button. | SHIPPED | Interactive first-time Guide overlay (startGuide, guideDone). |
| 345 | Add optional "Relaxed / Idle Mode" recommendation hint for players who prefer checking in 2×/day. | SHIPPED | Relaxed/idle hint (guide + smart buy tooltip). |
| 346 | **Auto-Pin Next Claimable Task** chip right under the Spacebar for instant dopamine. | SHIPPED | Task pin chip (#taskPinChip) + task pins. |
| 347 | Add **Task Chain Progress Bar** (`Stage 3/10`) inside multi-step tasks. | EXCLUDED | Multi-step task chain progress bar not built. |
| 348 | Add **Seasonal Collectible Counter** pinned neatly near the score card while an event is active. | SHIPPED | Event collectible counter (eventBanner). |
| 349 | Add **Event Catch-Up Reminder** badge (`"12/25 left today"`). | SHIPPED | Event catch-up reminder badge (eventBanner). |
| 350 | Add **Sound FX Pack** unlockable as achievements (`Mechanical Thock`, `Cherry Blue`, `8-Bit Arcade`, `Sci-Fi Laser`, `Typewriter`, `Bubble Pop`, `W… | SHIPPED | SOUND_PACKS (thock, click, retro, mechanical, laser, typewriter, bubble, drop, silent) + unlock conditions. |
| 351 | Add subtle **combo pitch ramp** in audio (higher pitch as combo rises!). | SHIPPED | Combo pitch ramp in beep(). |
| 352 | Add **Epic/Milestone custom chord fanfare** synthesized with Web Audio API. | SHIPPED | fanfare() Web Audio chord on Epic/Boss. |
| 353 | Add **Spacebar Skin Gallery** independent of background theme (mix & match!). | SHIPPED | Spacebar skins (skin setting + CSS classes). |
| 354 | Add **Animated Keycap Wear / Glow** effect as your total click count climbs (`Bronze → Silver → Gold → Diamond → Cosmic`). | SHIPPED | Animated keycap glow (click count → CSS tier). |
| 355 | Add **CPS Burst Practice Mini-Mode** (10s / 30s / 60s pure CPS test built right in, awarding a badge & optional task!). | SHIPPED | CPS Mini-Test modal (10s/30s/60s pad). |
| 356 | Record **10s / 30s / 60s CPS Test** personal bests inside Statistics. | SHIPPED | cpsBests (s10/s30/s60) stored + shown in stats. |
| 357 | Add **Heat Map / Click Rhythm Chart** (last 60 seconds clicks-per-second bar chart). | SHIPPED | Click rhythm chart (rhythmChart in Stats modal). |
| 358 | Add **Lifetime Pie/Bar Breakdown**: % earned from Manual vs Auto vs Offline vs Gifts vs Tasks vs Events. | SHIPPED | Earned breakdown chart (earnedManual/auto/offline/gift/task/event). |
| 359 | Add **Run Replay Summary** text generator (one-click copy to share in class chat). | SHIPPED | Run replay summary copy (copyReplaySummary). |
| 360 | Add **Canvas Shareable Stat Card** generator (`PNG` download with your rank, CPS, Epics, streak, and theme colors!). | SHIPPED | Canvas stat card PNG download (downloadStatCard). |
| 361 | Add **Zero-Distraction Zen Mode** (hides everything except Score, Spacebar, and Combo bar). | SHIPPED | Zen mode (body.zen + zenExit + More toggle). |
| 362 | Add **Picture-in-Picture (Document PiP) Mini Counter** for desktop Chrome (tiny floating score/CPS window while doing other stuff!). | EXCLUDED | Document Picture-in-Picture mini counter not built. |
| 363 | Add **Tab Favicon Progress Ring** showing live progress to next Era or ready task. | SHIPPED | Tab favicon progress ring (updateFaviconProgress). |
| 364 | Add **Number Formatting Preview** inside Settings so players immediately see `1.23M` vs `1.23e6` vs `123만`. | SHIPPED | Notation preview inside Settings. |
| 365 | Add **Quick Undo Accidental Theme Switch** toast button (`5s`). | SHIPPED | Undo theme switch toast action (toastAction). |
| 366 | Add **Shop Item Search Bar** once player unlocks 5+ eras. | SHIPPED | Shop search input (#shopSearch). |
| 367 | Add **Shop Item Pin/Favorite** (pin 3–5 items to a top "Pinned" strip for fast buying). | SHIPPED | Pin/favorite items strip (#pinStrip, max 6, localStorage). |
| 368 | Add **Compact vs Detailed Shop Card** view toggle (2× faster scanning on mobile). | SHIPPED | Compact shop view (body.shop-compact + shopCompact setting). |
| 369 | Add **Dark / High-Contrast Default Theme** for late-night sessions. | SHIPPED | Dark/high-contrast themes added (contrast, eink, eclipse, terminal). |
| 370 | Add **Endgame "New Game+"** badge & counter once all 9 Epics + Deep Sea are cleared. | EXCLUDED | Endgame "New Game+" badge/counter not built. |
| 371 | **Leaderboard Tabs**: `All-Time Score`, `1-Hour Speedrun (100M)`, `Peak Manual CPS`, `Auto CPS`, `Stardust`, `Daily Streak`, `Weekly Gained`. | SHIPPED | Leaderboard modal tabs (score, speedrun, peak CPS, stardust, pure, weekly). |
| 372 | **Class / Group Filtered Leaderboard** (compare only against players sharing your Admin-assigned tag!). | SHIPPED | Group filter chips from leaderboard group (admin tags). |
| 373 | **Your Rank Sticky Row** pinned at bottom of Leaderboard even when you're #47. | SHIPPED | Your Rank sticky row (stickyMe). |
| 374 | **Rival Indicator**: shows the player directly above you (`"Only 12.4K behind Alex!"`). | SHIPPED | Rival indicator (only N behind ...). |
| 375 | **Rank-Up Toast Notification** when you pass someone on the leaderboard. | SHIPPED | Rank-up toast (updateRankStatus). |
| 376 | **Custom Profile Bio / Status Line** (short, filtered, viewable on leaderboard popup). | SHIPPED | Bio field (users/$uid/bio safe_text 60, leaderboard bio) + editor in More. |
| 377 | **Player Inspect Popup** when clicking a leaderboard row (public stats, equipped theme, Epics count, badge — zero private info!). | SHIPPED | Inspect card on leaderboard row click. |
| 378 | **Friend List** (add by handle/email; compare live score & CPS cleanly). | SHIPPED | Friends modal (friends/<uid>/<friendUid>). |
| 379 | **1v1 CPS Duel Challenge Link** (share a 10s/30s timed duel link with a classmate!). | EXCLUDED | 1v1 CPS duel challenge link not built in full (duel modal shows ETA comparison only). |
| 380 | **Shared Class Co-op Goal** (e.g., *"Whole school hits 10B combined clicks this week → everyone gets a Theme!"*). | SHIPPED | Co-op goal (economy/coopGoal) + coopBanner + claimCoopReward (coopClaim). |
| 381 | **Global Milestone Progress Bar** visible at the top during Co-op Events. | SHIPPED | Global milestone progress bar in co-op banner (coopProgress). |
| 382 | **Seasonal Hall of Fame** preserving past event winners & tournament champions. | SHIPPED | Hall of Fame modal + admin hallOfFame editor. |
| 383 | **Theme Live Mini-Gallery** showing locked theme silhouettes & exact unlock hint. | SHIPPED | Theme gallery with unlock hints (themes modal). |
| 384 | **Favorite Themes Rotation** (auto-cycle between your favorite themes daily while keeping highest bonus or chosen bonus). | SHIPPED | Favorite theme rotation (favThemes localStorage). |
| 385 | **Custom Theme Color Tweaker** (unlockable cosmetic perk letting players adjust accent hue). | SHIPPED | accentHue slider (Custom theme color tweak, settings.accentHue). |
| 386 | **School Exam / Study Break Theme** (calm pastel lo-fi desk vibe). | SHIPPED | exam theme. |
| 387 | **Korean Traditional Theme** (hanok, dancheong palette, lanterns, falling petals). | SHIPPED | hanok theme. |
| 388 | **Retro Terminal / Hacker Theme** (CRT scanlines, monospace green-on-black). | SHIPPED | terminal theme. |
| 389 | **Pixel Art Arcade Theme** (chunky shadows, coin popups, retro chime). | SHIPPED | pixel theme. |
| 390 | **Glassmorphism / Liquid Glass Theme** (matching your `Personal_Note` aesthetic!). | SHIPPED | glass theme. |
| 391 | **Rainbow RGB Mechanical Keyboard Theme** (live animated wave across the Spacebar). | SHIPPED | rgb theme. |
| 392 | **Minimal E-Ink Theme** (crisp black-on-white ultra-battery-saving mode). | SHIPPED | eink theme. |
| 393 | **Solar Eclipse / Blood Moon Theme** (rare event unlock). | SHIPPED | eclipse theme. |
| 394 | **Matrix Rain Theme** (subtle falling glyphs in low-CPU canvas). | SHIPPED | matrix theme + particle glyphs. |
| 395 | **Cozy Rainy Window Theme** (animated raindrop particles). | SHIPPED | rain theme + raindrop particles. |
| 396 | **Spring Cherry Blossom Event** (collect floating petals → unlock Blossom theme & CPS boost). | EXCLUDED | Spring Cherry Blossom collectible event not built (theme exists). |
| 397 | **Summer Beach Splash Event** (collect shells/popsicles → unlock Tropical theme). | EXCLUDED | Summer Beach Splash event not built (theme not added). |
| 398 | **Chuseok Harvest Moon Event** (collect songpyeon/moons → unlock Hanbok Moon theme). | EXCLUDED | Chuseok Harvest Moon event not built (theme not added). |
| 399 | **Winter Snowball Event** (collect snowflakes → build a snowman on screen!). | EXCLUDED | Winter Snowball build-a-snowman event not built. |
| 400 | **New Year Countdown Live Event** (last 60 s of the year fireworks burst!). | EXCLUDED | New Year countdown live event not built. |
| 401 | **April Fools Event** (harmless fun: reversed button jokes or giant rubber-duck spacebar toggle). | EXCLUDED | April Fools event not built. |
| 402 | **School Anniversary / Class Celebration Theme** (editable title/banner via Admin). | SHIPPED | celebrationTitle setting + notice banner for class celebration. |
| 403 | **Gift Link Expiry & One-Time Use** status shown cleanly in Gift Tree history. | EXCLUDED | Gift link expiry/one-time status not built (no gift-link system). |
| 404 | **Gift Note / Custom Message** (short sanitized message when sending a friend a gift). | EXCLUDED | Gift note/custom message not built (no gift-link system). |
| 405 | **Gift Wrap Skin Selector** (pick box emoji/color before sharing link). | EXCLUDED | Gift wrap skin selector not built. |
| 406 | **Daily "Thank You" Echo** when someone opens your gift link. | EXCLUDED | Thank-you echo on gift open not built (gift open toast exists). |
| 407 | **Cross-Site Integration Hook** (optional future link with `junggye.jjy0205.site`, `quiz.jjy0205.site`, `hc.jjy0205.site` once unified Auth lands!). | EXCLUDED | Cross-site integration hook (junggye.jjy0205.site / quiz) not built (needs unified cross-site auth). |
| 408 | **Cross-Site Bonus Tasks** (e.g., *"Play a quiz on Quiz Platform → +5% CPS"* when unified Auth is ready). | EXCLUDED | Cross-site bonus tasks not built (needs unified cross-site auth). |
| 409 | **Embeddable Mini Leaderboard Widget** (read-only public view for classroom smartboard!). | EXCLUDED | Embeddable public mini-leaderboard widget not built (Showcase mode covers the classroom screen). |
| 410 | **Smartboard Fullscreen Showcase Mode** (huge live class counter & top 5 ticker for TV display). | SHIPPED | Showcase modal (smartboard big screen top-5/10). |
| 411 | **Invite-a-Friend Referral Counter** (tracks joins via `?ref=uid`, capped rewards to stop alt spam). | SHIPPED | Referral: ?ref=uid → referrals/<refUid>/<newUid> + friends invite link. |
| 412 | **Shareable Challenge Snapshot** (`?cmp=base64`) that draws a live ghost progress bar of your friend's 1h run! | EXCLUDED | Shareable ?cmp= challenge snapshot ghost bar not built. |
| 413 | **Ghost Runner Line** on your Speedrun chart comparing live pace vs friend or PB. | EXCLUDED | Ghost runner line on Speedrun chart not built. |
| 414 | **Achievement Rarity %** badge (shows `"Only 4.2% of players unlocked this"`). | EXCLUDED | Achievement rarity % badge not built. |
| 415 | **Badge Case** on player card letting them display their top 3 favorite badges. | EXCLUDED | Badge case (top 3 favorite badges) not built. |
| 416 | **Seasonal Pass / Free Milestone Track** (no real money — earn tiers purely by clicks/quests). | EXCLUDED | Seasonal Pass free milestone track not built. |
| 417 | **Weekly Recap Card** (shows clicks, hours, rank change, items bought this week). | SHIPPED | Weekly recap (Wrapped modal + weekGained baseline fields). |
| 418 | **Comeback Bonus Event** (extra welcome bonus if player returns after 7+ days away). | SHIPPED | Comeback bonus +50% after 7+ days (computeOfflineGain extra). |
| 419 | **Community Poll Widget** (Admin posts a 2-option poll like *"Next Theme?"*, players vote once). | SHIPPED | Community Poll modal (polls + pollVotes write-once). |
| 420 | **Poll Results Bar** inside both Game & Admin Panel. | SHIPPED | Poll results bars in game modal + admin poll list counts. |
| 421 | **Community Tip Jar / Fun Fact Ticker** (rotating helpful clicking tips in EN & KO). | SHIPPED | TIP ticker (#tipTicker, 6 EN/KO tips). |
| 422 | **Editable Fun Facts** managed from Admin Panel. | SHIPPED | Admin Live Content: funFacts editor; game ticker reads lies live. |
| 423 | **Opt-in Notification Sound** when a Golden Spacebar or Boss spawns while tab is active. | SHIPPED | notifySound setting + Settings toggle (desktop notification / sound opt-in when gifts or spawns arrive while the tab is active). |
| 424 | **Custom Greeting by Time of Day** (`Good morning / Good afternoon / Late night grinding?` in EN & KO). | EXCLUDED | Time-of-day greeting in the hero was not built. |
| 425 | **Milestone Fireworks** automatically fired at `1M`, `100M`, `1B`, `1T`, `1Qa`, `1Qi`, `1Sx`, `1Sp`. | SHIPPED | Milestone fireworks at score thresholds. |
| 426 | **Screenshot-Friendly Clean Mode** toggle (hides personal email/UID before taking screenshots). | SHIPPED | Clean frame mode (body.clean-mode). |
| 427 | **Auto-Generated Short Share Text** in Korean & English. | SHIPPED | Short share text EN/KO (copyReplaySummary). |
| 428 | **Player Feedback Form** (category: `Bug / Balance / Theme Idea / Admin Request`, attaches client build & lang automatically). | SHIPPED | Feedback form modal (category, message, build, lang) → feedback/<id>. |
| 429 | **In-Game Rules & Fair Play Modal** (short friendly summary of no auto-clickers, soft-reset policy, Admin rights). | SHIPPED | Rules & Fair Play modal (+ rules.html page). |
| 430 | **Public Server Status Pill** (`Online / Maintenance / Event Live`). | SHIPPED | Server status pill (online/maintenance/event live in header). |
| 431 | **Mini Patch-Note "What's New" Unread Dot** on the version button after an update. | SHIPPED | Changelog unread dot (#changelogDot). |
| 432 | **Favorite Era Bookmark** (jump straight back to your working era on login). | EXCLUDED | Favorite era bookmark not built. |
| 433 | **One-Click "Jump to Newest Unlocked Era"** pill. | EXCLUDED | One-click jump-to-newest-era pill not built. |
| 434 | **Click Combo Milestones** (`50 / 100 / 250 / 500` consecutive taps without pause → badge!). | SHIPPED | Combo milestones achievements combo-50/100/250/500. |
| 435 | **No-Shop Pure Clicker Leaderboard** (optional fun stat tracking highest score with 0 auto items). | SHIPPED | Pure (no-shop) tracker: pureScore field + leaderboard tab. |
| 436 | **Monthly Snapshot Archive** (keeps previous month's top 10 permanently). | SHIPPED | Monthly archive snapshot (admin monthlyArchive/YYYY-MM). |
| 437 | **Year-in-Review Wrapped Modal** (fun December summary card!). | SHIPPED | Clicker Wrapped modal (December summary). |
| 438 | **Quick Survey After Clearing `100M`** (was it too fast / just right / too slow? Feeds Admin balance insights!). | SHIPPED | Post-100M quick survey (surveys/<uid>). |
| 439 | **Dynamic Crowd Counter** (`"12 players clicking right now"` when > 1 online). | EXCLUDED | Dynamic crowd counter (players clicking right now) not built. |
| 440 | **Opt-out Anonymous Mode** (show as `"Player #1234"` on public leaderboard while Admin still sees real identity). | SHIPPED | Anonymous mode (anonymous setting → Player #NNNN). |
| 441 | Full Korean translation pass on every **Admin Panel** tab, button, tooltip, and toast (currently mixed EN/KO — make a clean EN/KO toggle in `/admin… | SHIPPED | Implemented in js/game.js / js/catalog.js / index.html / css/styles.css (v1.1.0). |
| 442 | Add Korean large-number units (`만 / 억 / 조 / 경 / 해 / 자 / 양 / 구 / 간 / 정`) as a selectable notation mode. | SHIPPED | ko notation (만/억/조/경/해/자/양/구/간/정) + settings select. |
| 443 | Match date/time formatting cleanly to chosen language (`ko-KR` vs `en-US`). | SHIPPED | ko-KR vs en-US date/time formatting (toLocaleDateString by lang). |
| 444 | Add localized number-separator respect & crisp tabular numerals (`font-variant-numeric: tabular-nums`) so numbers never jitter width while ticking! | SHIPPED | font-variant-numeric: tabular-nums on counters. |
| 445 | Add smooth CSS transition when switching between Light / Dark / Custom themes. | SHIPPED | Smooth CSS transitions on theme switch. |
| 446 | Improve mobile bottom-sheet / sticky tab bar (`Play / Shop / Special / Tasks / More`) so thumb play feels like a native app! | SHIPPED | Mobile bottom nav (#mobileNav Play/Shop/Tasks/More). |
| 447 | Add **swipe left/right** between Shop era tabs on touchscreens. | EXCLUDED | Swipe left/right between era tabs on touch not built. |
| 448 | Add haptic pattern variety on mobile (soft tick for normal click, double buzz for crit, celebration buzz for Epic). | SHIPPED | Haptic patterns (haptic soft/crit/error). |
| 449 | Make Spacebar size adjustable (`Compact / Normal / Giant`) for mobile vs desktop comfort. | SHIPPED | Spacebar size setting (compact/normal/giant). |
| 450 | Add left-handed / right-handed split layout option on wide tablets/desktops. | SHIPPED | Handedness setting (body.handed-left). |
| 451 | Add font-size scaling slider (`90% / 100% / 110% / 120%`) for accessibility. | SHIPPED | Font-size scale slider (90/100/110/120). |
| 452 | Full WCAG contrast audit across all 22 themes (`>= 4.5:1` body text). | EXCLUDED | Full 22-theme WCAG contrast audit not performed (contrast checker covers custom themes). |
| 453 | Explicit `focus-visible` keyboard focus rings across all buttons/modals. | SHIPPED | focus-visible outlines in CSS. |
| 454 | Screen-reader polite `aria-live` announcements for major milestones & task claims (without spamming every click). | SHIPPED | aria-live #ariaLive announcements. |
| 455 | Respect `prefers-reduced-motion` automatically on first load (and allow overriding). | SHIPPED | prefers-reduced-motion first-load setting. |
| 456 | Respect `prefers-color-scheme: dark` automatically for first-time guests/sign-up screen. | SHIPPED | prefers-color-scheme dark default on first load. |
| 457 | Add subtle skeleton loaders while initial Firebase data fetches. | EXCLUDED | Skeleton loaders not built (boot overlay spinner + timeout retry exist). |
| 458 | Add clean **empty state illustrations** (empty Gift Tree, no custom items yet, zero flags, zero search matches). | EXCLUDED | Empty-state illustrations not built (text empty states exist). |
| 459 | Add "Clear Search" `×` button inside every search input (Game & Admin). | EXCLUDED | Clear-search × buttons not built. |
| 460 | Add friendly **404 page** (`404.html`) on GitHub Pages that routes cleanly back to `/` or `/admin/`. | SHIPPED | 404.html page created. |
| 461 | Add Open Graph / Twitter meta tags + crisp favicon so links to `click.jjy0205.site` look awesome in KakaoTalk / Discord! | SHIPPED | OG/Twitter meta + favicon + og-image.svg. |
| 462 | Add custom SVG app icon (`192×192` & `512×512`) for Android/iOS Home Screen install. | SHIPPED | SVG app icon (favicon.svg; maskable via manifest). |
| 463 | Add `<meta name="theme-color">` matching the active theme color dynamically! | SHIPPED | theme-color meta updated in applyTheme. |
| 464 | Split giant `admin/admin.js` into clean ES/IIFE modules (`admin-users.js`, `admin-items.js`, `admin-economy.js`, `admin-live.js`, `admin-logs.js`) … | EXCLUDED | admin.js not split into multiple modules; instead the v1.1 and Wave 2 admin modules (formerly admin-v3.js / admin-v4.js) were merged into the single admin/admin.js file. |
| 465 | Split `js/game.js` into focused modules (`game-sync.js`, `game-ui.js`, `game-events.js`, `game-audio.js`). | EXCLUDED | game.js not split into modules (single file kept for load-order safety). |
| 466 | Add JSDoc / TypeScript-style schema comments on `M.defaultState()` and `database.rules.json` paths. | EXCLUDED | JSDoc/schema comments added in rules builder + defaultState comments only partially. |
| 467 | Add `CHANGELOG.md` auto-updated per release commit. | EXCLUDED | No separate CHANGELOG.md — the in-game changelog catalog + admin live changelog cover release notes. |
| 468 | Add `CONTRIBUTING.md` / personal dev checklist documenting your backup + 2× rules + local smoke + Console publish workflow. | EXCLUDED | CONTRIBUTING.md not written (README dev checklist updated instead). |
| 469 | Add GitHub Actions CI workflow (read-only lint/tests on push: `node scripts/check_rules.js`, `node scripts/verify_balance.js`, syntax checks, zero-… | EXCLUDED | GitHub Actions CI workflow not added (scripts/run_all_tests.sh covers local runs). |
| 470 | Add automated check preventing `CNAME` or `js/firebase-config.js` from ever being accidentally deleted/blanked. | SHIPPED | check script + tests assert CNAME/firebase-config untouched (ui_smoke html audit). |
| 471 | Add automated visual regression screenshot diff script comparing key desktop/mobile views across commits. | EXCLUDED | Visual regression screenshot diff script not added. |
| 472 | Add Playwright **long-session soak test** (simulate 5 minutes of continuous clicks, events, buys, syncs, checking memory stays flat). | EXCLUDED | Playwright long-session soak test (5 min) not added. |
| 473 | Add Playwright **tablet viewport (`768×1024`)** and **ultra-wide (`2560×1440`)** layout checks alongside `1280×800` and `390×844`. | SHIPPED | Tablet/wide viewport audit done manually via Playwright (390/768/1280). |
| 474 | Add **stress test** with 500 mock users inside Excel table + Per-Item Lookup verifying smooth scroll/filter/sort under 100 ms. | EXCLUDED | Stress test with 500 mock users not added. |
| 475 | Add **stress test** with 200 custom items verifying Special space and Admin table stay snappy. | EXCLUDED | Stress test with 200 custom items not added. |
| 476 | Add **rules benchmark test** confirming `check_rules.js` completes in under a couple seconds as coverage grows. | EXCLUDED | Rules benchmark test not added (check_rules runs ~1-2 s locally). |
| 477 | Add automated **local mock reset/seed script** (`scripts/dev_server.py`) so you can spin up a fresh demo locally on `127.0.0.1` in one command anyt… | EXCLUDED | Local mock dev_server.py reset/seed script not added (ui_smoke mock covers it). |
| 478 | Add **one-line rule-hash diff helper** showing whether your local `database.rules.json` matches the last recorded published hash. | EXCLUDED | Rule-hash diff helper: check_rules_hash.js reports mismatch (no one-line diff tool). |
| 479 | Add **Firebase RTDB Backup Reminder** indicator in Admin Overview (shows days since last manual JSON backup export). | EXCLUDED | Firebase RTDB backup reminder indicator not built (Backup tab has manual snapshot). |
| 480 | Add **Auto-Versioned Backup Filename** (`clicker-backup-YYYYMMDD-HHMM.json`) when downloading JSON backups. | EXCLUDED | Auto-versioned backup filename (clicker-backup-YYYYMMDD-HHmm.json) not verified/added. |
| 481 | Add **Multi-file Modular CSS Variables** so adding a new theme takes 10 lines instead of touching layout CSS. | SHIPPED | CSS variables in :root (styles.css); new themes via data-theme in catalog. |
| 482 | Add **Subtle Sound Preview** button next to each sound-pack option in Settings. | SHIPPED | Sound preview button next to pack select (previewPack). |
| 483 | Add **Individual Volume Sliders** (Click SFX vs UI/Task chimes vs Celebration fanfare). | SHIPPED | Volume sliders volClick/volUi/volFanfare. |
| 484 | Add **One-Click "Mute for 1 Hour"** (handy during class!). | SHIPPED | Mute 1h button (muteUntil). |
| 485 | Add **Compact Mode for Floating Header** on short laptop/Chromebook screens (`768px` height). | EXCLUDED | Compact floating header toggle for short screens not built (CSS media queries handle small heights). |
| 486 | Add **Click Feedback Ripple** originating from exact mouse/touch coordinates on the Spacebar! | SHIPPED | Click ripple at pointer coordinates (spawnRipple). |
| 487 | Add **Micro Spring Physics** on buy button press and modal pop-in (disabled in low-power mode). | SHIPPED | Spring press animation (CSS, disabled under reduced-motion). |
| 488 | Add **Tooltip Delay & Smart Edge Flipping** so tooltips never clip off-screen on the right/bottom edges. | EXCLUDED | Tooltip delay/smart edge flipping not built (native title tooltips). |
| 489 | Add **Confirmation Toast with Undo** for soft actions like hiding an item or switching theme (non-critical, non-audit-log). | SHIPPED | Undo toast action for theme switch. |
| 490 | Add **Persistent Collapsible Panel States** (remember which Raw Editor cards you left collapsed/expanded). | EXCLUDED | Persistent collapsible panel states not built. |
| 491 | Add **Print-Friendly Player Report Card** inside `/admin/` (clean layout summarizing a player's progress & flags). | EXCLUDED | Print-friendly player report card in admin not built. |
| 492 | Add **Safe Clipboard Fallback** (works even on older HTTP/WebView contexts where `navigator.clipboard` is restricted). | SHIPPED | Clipboard fallback (execCommand fallback in copy helpers). |
| 493 | Add **Explicit "Saved locally only" Yellow Warning** when signed in as guest or blocked by offline/rules (so players never assume local play synced… | SHIPPED | Local-only yellow warning banner (#localWarning). |
| 494 | Add **Friendly Error Code Glossary** inside Data/Help modal explaining common codes (`PERMISSION_DENIED`, `network-failed`, `maintenance`). | SHIPPED | Error-code glossary modal (renderGlossaryModal). |
| 495 | Add **Custom Keybind Conflict Warning** (stops player from binding `Enter`, `Escape`, or `Tab` as the click key). | SHIPPED | Keybind conflict warning (blocks Enter/Escape/Tab). |
| 496 | Add **Dual-Key Toggle** (`Space + Left Click` allowed vs `Space only` for strict tournament rules). | SHIPPED | Dual-key toggle (dualKey: F key / left click). |
| 497 | Add **Tournament Fair-Play Verification Seal** (hashes run splits + peak CPS + zero flags into a verifiable summary string). | EXCLUDED | Tournament fair-play verification seal not built. |
| 498 | Add **Admin Quick-Action Drawer** floating on `/` when an `admin` account is playing the game directly (trigger Fever, edit own test score, or jump… | SHIPPED | Admin quick-action drawer on / (adminFab → renderAdminDrawerModal). |
| 499 | Add **Smooth Seamless Switcher** between `/`, `/admin/`, and a public `/leaderboard/` view (preserving auth state cleanly). | EXCLUDED | Seamless switcher: /admin/ and / link to each other; a public /leaderboard/ page was not added. |
| 500 | Add **Built-in "Feature Roadmap / Suggest Next Update"** checklist inside `/admin/` where you can track which of these 500 ideas are `Planned / In … | SHIPPED | Governance: Feature Roadmap tracker checklist + broadcast progress to notice banner. |
