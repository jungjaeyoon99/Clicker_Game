/* ============================================================================
   Clicker_Game — js/catalog.js
   Static game content: eras, regular shop catalog, epic milestones, themes,
   tasks, achievements, Stardust Universe generators & upgrades, speedrun goals,
   changelog, i18n dictionary.
   ========================================================================== */
(function (global) {
  'use strict';

  /* ── Balance scale (24h+ tuning, #14205) ────────────────────────────────────
     RAW holds the classic long-form cost ladder (Stone 10 → Hadal Engine 6.4e48).
     To land the 24h+ play-time target AND keep the suffix goals (1T · 1Qa · 1Qi ·
     1Sx · 1Sp+) meaningful during the late game, costs / CPS above 1e3 are
     log-compressed:   newLog = 3 + (log10(x) - 3) * K   with K = 0.524
     so 6.4e48 → ~1.1e27 (final epic), while ≤ 1e3 stays untouched.
     scripts/verify_balance.js simulates a greedy active player on the FINAL
     catalog and prints time-to-milestone for every era / epic / goal. */
  var BALANCE_K = 0.524;
  function sc(x) {
    if (!x || x <= 1000) return x;
    var nl = 3 + (Math.log10(x) - 3) * BALANCE_K;
    var v = Math.pow(10, nl);
    var mag = Math.pow(10, Math.floor(nl) - 2);
    return Math.max(1, Math.round(v / mag) * mag) || v;
  }

  /* ── Payback curve (seconds for level-0 cost to repay itself) ─────────────
     This is the real balance dial for the 24h+ target (#14205). Each era has a
     base payback; items inside an era fan out 0.75× → 1.30× of it.  CPS is
     DERIVED from cost ÷ payback so the curve never drifts out of shape. */
  var PAYBACK_MULT = 2.3;  // global dial (see scripts/verify_balance.js)
  var ERA_PAYBACK = { stone: 30, tools: 45, school: 60, nature: 95, animals: 170, food: 330, sports: 520, land: 760,
    water: 1150, air: 1450, energy: 1850, computing: 2250, spaceflight: 2700, spaceships: 3300, quantum: 4000,
    cosmic: 6800, deepsea: 9000 };

  /* Prestige requirement (cumulative lifetime score) — first loop opens at the
     Deep Sea frontier (1e25); each further prestige needs 1000× more. */
  function prestigeReq(p, econ) {
    var tn = (econ && econ.tuning) || {};
    var base = (typeof tn.prestigeReqBase === 'number' && isFinite(tn.prestigeReqBase)) ? tn.prestigeReqBase : 1e26;
    var growth = (typeof tn.prestigeReqGrowth === 'number' && isFinite(tn.prestigeReqGrowth)) ? tn.prestigeReqGrowth : 1000;
    return base * Math.pow(growth, p || 0);
  }

  /* ── Eras (17 progression stages) ───────────────────────────────────────── */
  var ERAS = [
    { id: 'stone', icon: '🪨', en: 'Stone Age', ko: '돌 시대', unlockAt: 0, loreEn: 'A pebble in hand, an empire in mind. Every legend starts with a single tap.', loreKo: '손안의 조약돌 하나로 제국을 꿈꾸던 시절. 모든 전설은 단 한 번의 탭에서 시작됩니다.' },
    { id: 'tools', icon: '🔪', en: 'Tools & Ammo', ko: '도구 · 탄약', unlockAt: 120, loreEn: 'Shaped stone and forged steel turn bare hands into a workforce.', loreKo: '다듬은 돌과 벼려낸 강철이 맨손을 일꾼으로 바꿉니다.' },
    { id: 'school', icon: '✏️', en: 'Everyday & School', ko: '일상 · 학교', unlockAt: 15e3, loreEn: 'Pencils, notes and calculators — the quiet tools of a class 1-2 genius.', loreKo: '연필, 공책, 계산기 — 1학년 2반 천재의 조용한 도구들.' },
    { id: 'nature', icon: '🌩️', en: 'Nature & Weather', ko: '자연 · 날씨', unlockAt: 4e5, loreEn: 'Raindrops fall, thunder rolls, and the volcano answers.', loreKo: '빗방울이 떨어지고 천둥이 울리면 화산이 대답합니다.' },
    { id: 'animals', icon: '🐾', en: 'Animals', ko: '동물', unlockAt: 5e6, loreEn: 'From a curious mouse to a soaring eagle — nature joins the team.', loreKo: '호기심 많은 생쥐부터 하늘을 나는 독수리까지, 자연이 팀에 합류합니다.' },
    { id: 'food', icon: '🍔', en: 'Food & Energy', ko: '음식 · 에너지', unlockAt: 6e7, loreEn: 'Pizza and coffee fuel the midnight grind.', loreKo: '피자와 커피가 한밤중의 클릭을 지탱합니다.' },
    { id: 'sports', icon: '⚽', en: 'Sports', ko: '스포츠', unlockAt: 6e8, loreEn: 'Every tap is a shot on goal. Keep your form.', loreKo: '모든 탭이 골대를 향한 슈팅. 폼을 유지하세요.' },
    { id: 'land', icon: '🚗', en: 'Land Vehicles', ko: '육상 교통수단', unlockAt: 5e9, loreEn: 'Wheels hit the road and the whole world starts moving.', loreKo: '바퀴가 도로를 만나자 온 세상이 움직이기 시작합니다.' },
    { id: 'water', icon: '🚢', en: 'Watercraft', ko: '선박', unlockAt: 5e10, loreEn: 'Beyond the harbor, silent torpedoes and cruise ships glide.', loreKo: '항구 너머로 조용한 어뢰와 크루즈선이 미끄러집니다.' },
    { id: 'air', icon: '✈️', en: 'Aircraft', ko: '항공기', unlockAt: 5e11, loreEn: 'The sky is no longer the limit — it is a lane.', loreKo: '하늘은 한계가 아니라 길이 됩니다.' },
    { id: 'energy', icon: '⚡', en: 'Renewable & Industrial Energy', ko: '에너지 산업', unlockAt: 5e12, loreEn: 'Stars caught in a bottle — solar, wind and fusion at full tide.', loreKo: '병에 담긴 별 — 태양광, 바람, 핵융합이 만조를 이룹니다.' },
    { id: 'computing', icon: '💻', en: 'Computing & AI', ko: '컴퓨팅 · AI', unlockAt: 5e13, loreEn: 'Silicon dreams: racks hum, AI cores wake up.', loreKo: '실리콘의 꿈: 서버 랙이 웅웅거리고 AI 코어가 깨어납니다.' },
    { id: 'spaceflight', icon: '🛰️', en: 'Spaceflight & Satellites', ko: '우주비행 · 위성', unlockAt: 5e14, loreEn: 'Orbit achieved. The blue marble shrinks behind you.', loreKo: '궤도 도달. 푸른 구체가 등 뒤로 작아집니다.' },
    { id: 'spaceships', icon: '🚀', en: 'Spaceship Series', ko: '우주선 시리즈', unlockAt: 5e15, loreEn: 'Shuttles and dreadnoughts — the fleet expands past the Mars belt.', loreKo: '셔틀과 드레드노트 — 함대가 화성 궤도 너머로 확장됩니다.' },
    { id: 'quantum', icon: '⚛️', en: 'Quantum & Theoretical Tech', ko: '양자 · 이론 기술', unlockAt: 5e16, loreEn: 'Qubits whisper in two places at once.', loreKo: '큐비트가 동시에 두 곳에서 속삭입니다.' },
    { id: 'cosmic', icon: '🌌', en: 'Cosmic Phenomena', ko: '우주 현상', unlockAt: 5e17, loreEn: 'Comets, nebulae and black holes — the universe bends the knee.', loreKo: '혜성, 성운, 블랙홀 — 우주가 무릎을 굽힙니다.' },
    { id: 'deepsea', icon: '🌊', en: 'Deep Sea Expedition', ko: '심해 탐사', unlockAt: 5e18, loreEn: 'Down past the sunlight, something ancient hums.', loreKo: '햇빛이 사라진 아래, 고대의 무언가가 낮게 울립니다.' }
  ];

  /* ── Synergy cards (#306): a source item boosts a target item's output ───── */
  var SYNERGIES = [
    { id: 'solar-sat', from: 'solar-panel', to: 'satellite', pct: 0.01, en: 'Solar Arrays boost Satellites by +1% each', ko: '태양광 패널이 인공위성을 개당 +1% 강화' },
    { id: 'wind-drone', from: 'wind-turbine', to: 'drone', pct: 0.01, en: 'Wind Turbines boost Drones by +1% each', ko: '풍력 터빈이 드론을 개당 +1% 강화' },
    { id: 'laptop-ai', from: 'laptop', to: 'ai-core', pct: 0.01, en: 'Laptops boost AI Cores by +1% each', ko: '노트북이 AI 코어를 개당 +1% 강화' },
    { id: 'coffee-pencil', from: 'coffee', to: 'pencil', pct: 0.02, en: 'Coffee boosts Pencils by +2% each', ko: '커피가 연필을 개당 +2% 강화' },
    { id: 'dog-cat', from: 'dog', to: 'cat', pct: 0.02, en: 'Dogs boost Cats by +2% each', ko: '강아지가 고양이를 개당 +2% 강화' },
    { id: 'bike-car', from: 'bicycle', to: 'car', pct: 0.01, en: 'Bicycles boost Cars by +1% each', ko: '자전거가 자동차를 개당 +1% 강화' },
    { id: 'nebula-comet', from: 'nebula', to: 'comet', pct: 0.01, en: 'Nebulae boost Comets by +1% each', ko: '성운이 혜성을 개당 +1% 강화' }
  ];

  /* ── Active skills (#301) — cooldowns/durations are in ms; tuned by stardust upgrades ── */
  var SKILLS = [
    { id: 'overdrive', icon: '⚡', en: 'Overdrive', ko: '오버드라이브', descEn: '15s of ×3 manual clicks', descKo: '15초 동안 수동 클릭 ×3', durationMs: 15000, cooldownMs: 300000 },
    { id: 'surge', icon: '🚀', en: 'Auto Surge', ko: '오토 서지', descEn: '30s of ×2.5 auto CPS', descKo: '30초 동안 자동 CPS ×2.5', durationMs: 30000, cooldownMs: 600000 },
    { id: 'warp', icon: '⏳', en: 'Time Warp', ko: '타임 워프', descEn: 'Instantly claim 5 minutes of auto CPS', descKo: '자동 CPS 5분 치를 즉시 획득', durationMs: 0, cooldownMs: 1800000, instantSec: 300 }
  ];

  /* ── Milestone bonus (#304): every milestone owned multiplies that item's output ── */
  var MILESTONES = [10, 25, 50, 100, 200];
  var MILESTONE_BONUS = 0.25; // +25% per milestone (tuned from ×2 to keep the 24h+ balance target)

  /* ── Challenge Runs (#315) ─────────────────────────────────────────────────── */
  var CHALLENGES = [
    { id: 'no-auto', icon: '🚫', en: 'No Auto CPS Challenge', ko: '자동 CPS 금지 챌린지', descEn: 'Reach 100K lifetime score without any auto-gain item.', descKo: '자동 생산 아이템 없이 누적 100K 달성', goal: 1e5, rewardCps: 0.03, disableAuto: true },
    { id: 'minimalist', icon: '🧘', en: 'Minimalist Challenge', ko: '미니멀리스트 챌린지', descEn: 'Own at most 10 of each item and reach 1M lifetime score.', descKo: '각 아이템 최대 10개만 보유하고 누적 1M 달성', goal: 1e6, rewardCps: 0.03, maxOwnedCap: 10 },
    { id: 'speed-blitz', icon: '🏎️', en: 'Speed Blitz', ko: '스피드 블리츠', descEn: 'Reach 1M lifetime score within 15 minutes of starting the run.', descKo: '시작 후 15분 이내에 누적 1M 달성', goal: 1e6, rewardCps: 0.05, timeLimitMs: 900000 },
    { id: 'hard-mode', icon: '🔥', en: 'Hard Mode', ko: '하드 모드', descEn: '1.25× cost scaling — reach 10M lifetime score.', descKo: '비용 1.25배 — 누적 10M 달성', goal: 1e7, rewardCps: 0.05, costMult: 1.25 }
  ];

  /* ── Sound FX packs (#350) — synthesized via Web Audio (no asset files) ──── */
  var SOUND_PACKS = [
    { id: 'thock', en: 'Mechanical Thock', ko: '기계식 톡', wave: 'triangle', freq: 260, dur: 0.06, unlock: null },
    { id: 'click', en: 'Cherry Blue', ko: '체리 블루', wave: 'square', freq: 900, dur: 0.03, unlock: null },
    { id: 'retro', en: '8-Bit Arcade', ko: '8비트 아케이드', wave: 'square', freq: 520, dur: 0.06, unlock: null },
    { id: 'mechanical', en: 'Typewriter', ko: '타자기', wave: 'sawtooth', freq: 320, dur: 0.05, unlock: null },
    { id: 'laser', en: 'Sci-Fi Laser', ko: 'SF 레이저', wave: 'sine', freq: 1400, dur: 0.07, unlock: 'clicks-1k' },
    { id: 'typewriter', en: 'Water Drop', ko: '물방울', wave: 'sine', freq: 700, dur: 0.09, unlock: 'clicks-100k' },
    { id: 'bubble', en: 'Bubble Pop', ko: '버블 팝', wave: 'sine', freq: 1100, dur: 0.05, unlock: 'own-50' },
    { id: 'drop', en: 'Sci-Fi Pulse', ko: 'SF 펄스', wave: 'triangle', freq: 480, dur: 0.1, unlock: 'burst-10' },
    { id: 'silent', en: 'Silent', ko: '무음', wave: 'none', freq: 0, dur: 0, unlock: null }
  ];

  /* ── Fun-fact / tip ticker (built-in fallback, admin can override in RTDB) ── */
  var TIPS = [
    { en: 'Tip: every 10 / 25 / 50 / 100 / 200 owned of an item boosts that item\'s output!', ko: '팁: 아이템을 10 / 25 / 50 / 100 / 200개 보유할 때마다 그 아이템의 생산량이 강화됩니다!' },
    { en: 'Tip: press B to Smart Buy the single most efficient affordable item.', ko: '팁: B 키를 누르면 가장 효율 좋은 아이템을 스마트 구매합니다.' },
    { en: 'Tip: keep your combo alive — 50 consecutive taps powers up your X1.50 combo bonus.', ko: '팁: 50번 연속 탭하면 콤보 보너스가 최대치까지 올라갑니다.' },
    { en: 'Tip: equip a theme to activate its CPS bonus — it only applies while equipped.', ko: '팁: 테마를 장착해야 CPS 보너스가 적용됩니다.' },
    { en: 'Tip: skills (Overdrive / Auto Surge / Time Warp) are free extra DPS — use them!', ko: '팁: 스킬(오버드라이브 / 오토 서지 / 타임 워프)은 공짜 딜량입니다 — 꼭 쓰세요!' },
    { en: 'Tip: Prestige keeps Epics, Themes, Achievements and Stardust upgrades forever.', ko: '팁: 환생을 해도 에픽, 테마, 업적, 스타더스트 업그레이드는 영구히 유지됩니다.' }
  ];

  /* ── Event icons per era (background evolution #329 / depth meters #338-339) ── */
  var ERA_STAGE_STYLE = { stone: 0, tools: 1, school: 1, nature: 2, animals: 2, food: 3, sports: 3, land: 3, water: 4, air: 4, energy: 5, computing: 5, spaceflight: 6, spaceships: 6, quantum: 7, cosmic: 7, deepsea: 8 };

  /* ── Regular catalog ────────────────────────────────────────────────────── */
  /* [id, era, icon, en, ko, cost, scale, cps, opts?] */
  var RAW = [
    /* 1 Stone Age */
    ['stone', 'stone', '🪨', 'Stone', '돌멩이', 10, 1.1, 0.1],
    ['pebble', 'stone', '🔘', 'Pebble', '조약돌', 45, 1.12, 0.5],
    ['sharp-rock', 'stone', '🪨', 'Sharp Rock', '뾰족한 돌', 260, 1.15, 2],
    ['wooden-club', 'stone', '🏏', 'Wooden Club', '나무 몽둥이', 1500, 1.18, 10],
    /* 2 Tools & Ammo */
    ['knife', 'tools', '🔪', 'Knife', '칼', 30, 1.1, 0.2],
    ['revolver', 'tools', '🔫', 'Revolver', '리볼버', 120, 1.3, 2],
    ['rifle', 'tools', '🎯', 'Rifle', '소총', 500, 1.4, 5],
    ['bullet', 'tools', '💥', 'Bullet', '총알', 6000, 4, 0, { mult: 2, maxOwned: 1, desc: 'A messenger of fate at deadly speed. x2 ALL clicks!', descKo: '치명적인 속도로 달려오는 운명의 전령. 모든 클릭 ×2!' }],
    ['axe', 'tools', '🪓', 'Axe', '도끼', 8000, 1.25, 45],
    ['hammer', 'tools', '🔨', 'Hammer', '망치', 30000, 1.25, 160],
    ['pickaxe', 'tools', '⛏️', 'Pickaxe', '곡괭이', 120000, 1.28, 600],
    /* 3 Everyday & School */
    ['pencil', 'school', '✏️', 'Pencil', '연필', 180000, 1.3, 750],
    ['eraser', 'school', '🧽', 'Eraser', '지우개', 900000, 1.3, 3600],
    ['notebook', 'school', '📒', 'Notebook', '공책', 4.5e6, 1.32, 16000],
    ['calculator', 'school', '🧮', 'Calculator', '계산기', 2.2e7, 1.35, 75000],
    ['mini-launcher', 'school', '🧨', 'Mini Launcher', '미니 런처', 2.4e7, 1.5, 60000],
    ['bullet-storm', 'school', '🔫', 'Bullets', '총탄 세례', 99999, 4, 0, { mult: 2, maxOwned: 1, desc: 'Heralds of war. x2 ALL clicks!', descKo: '전쟁의 선봉. 모든 클릭 ×2!' }],
    ['machine-gun', 'school', '🔫', 'Machine Gun', '기관총', 4e7, 1.4, 1.1e5],
    ['laptop', 'school', '💻', 'Laptop', '노트북', 9e7, 1.38, 4.2e5],
    /* 4 Nature & Weather */
    ['grenade', 'nature', '💣', 'Grenade', '수류탄', 1.6e8, 1.4, 6.5e5],
    ['sniper-rifle', 'nature', '🎯', 'Sniper Rifle', '저격총', 3e8, 1.4, 1.2e6],
    ['uzi', 'nature', '🔫', 'Uzi', '우지', 7e8, 1.4, 2.6e6],
    ['raindrop', 'nature', '💧', 'Raindrop', '빗방울', 1.4e9, 1.4, 5e6],
    ['snowflake', 'nature', '❄️', 'Snowflake', '눈송이', 5e9, 1.42, 1.6e7],
    ['wind-gust', 'nature', '🌬️', 'Wind Gust', '돌풍', 1.8e10, 1.42, 5.2e7],
    ['thunderbolt', 'nature', '⚡', 'Thunderbolt', '번개', 6e10, 1.45, 1.6e8],
    ['volcano', 'nature', '🌋', 'Volcano', '화산', 2e11, 1.45, 4.8e8],
    /* 5 Animals */
    ['heavy-tank', 'animals', '🚛', 'Heavy Tank', '중전차', 5e6, 1.4, 1.5e5],
    ['mouse', 'animals', '🐭', 'Mouse', '생쥐', 1e12, 1.45, 2.2e9],
    ['cat', 'animals', '🐱', 'Cat', '고양이', 4e12, 1.45, 8e9],
    ['dog', 'animals', '🐶', 'Dog', '강아지', 1.6e13, 1.46, 3e10],
    ['horse', 'animals', '🐴', 'Horse', '말', 6e13, 1.46, 1e11],
    ['dolphin', 'animals', '🐬', 'Dolphin', '돌고래', 2.4e14, 1.48, 3.6e11],
    ['eagle', 'animals', '🦅', 'Eagle', '독수리', 9e14, 1.48, 1.25e12],
    /* 6 Food & Energy */
    ['apple', 'food', '🍎', 'Apple', '사과', 3.4e15, 1.48, 4.2e12],
    ['pizza', 'food', '🍕', 'Pizza', '피자', 1.3e16, 1.5, 1.5e13],
    ['coffee', 'food', '☕', 'Coffee', '커피', 5e16, 1.5, 5.2e13],
    ['energy-drink', 'food', '🥤', 'Energy Drink', '에너지 드링크', 2e17, 1.5, 1.9e14],
    ['sushi', 'food', '🍣', 'Sushi', '초밥', 8e17, 1.52, 7e14],
    /* 7 Sports */
    ['soccer-ball', 'sports', '⚽', 'Soccer Ball', '축구공', 3e18, 1.52, 2.4e15],
    ['basketball', 'sports', '🏀', 'Basketball', '농구공', 1.2e19, 1.52, 8.8e15],
    ['tennis-racket', 'sports', '🎾', 'Tennis Racket', '테니스 라켓', 5e19, 1.53, 3.4e16],
    ['skateboard', 'sports', '🛹', 'Skateboard', '스케이트보드', 2e20, 1.53, 1.25e17],
    ['dumbbell', 'sports', '🏋️', 'Dumbbell', '덤벨', 8e20, 1.54, 4.8e17],
    /* 8 Land vehicles */
    ['bicycle', 'land', '🚲', 'Bicycle', '자전거', 3.2e21, 1.54, 1.8e18],
    ['scooter', 'land', '🛵', 'Scooter', '스쿠터', 1.3e22, 1.54, 6.8e18],
    ['car', 'land', '🚗', 'Car', '자동차', 5.2e22, 1.55, 2.6e19],
    ['truck', 'land', '🚚', 'Truck', '트럭', 2.1e23, 1.55, 9.8e19],
    ['bulldozer', 'land', '🚜', 'Bulldozer', '불도저', 8.5e23, 1.56, 3.8e20],
    ['race-car', 'land', '🏎️', 'Race Car', '경주용 차', 3.4e24, 1.56, 1.45e21],
    /* 9 Watercraft */
    ['kayak', 'water', '🛶', 'Kayak', '카약', 1.4e25, 1.56, 5.6e21],
    ['sailboat', 'water', '⛵', 'Sailboat', '요트', 5.6e25, 1.57, 2.2e22],
    ['speedboat', 'water', '🚤', 'Speedboat', '쾌속정', 2.2e26, 1.57, 8.5e22],
    ['torpedo', 'water', '🚀', 'Torpedo', '어뢰', 99999999, 4, 0, { mult: 2, maxOwned: 1, desc: 'A silent stalker of the deep. x2 ALL clicks!', descKo: '심해를 조용히 노리는 추적자. 모든 클릭 ×2!' }],
    ['submarine', 'water', '🚢', 'Submarine', '잠수함', 9e26, 1.58, 3.2e23],
    ['cruise-ship', 'water', '🛳️', 'Cruise Ship', '크루즈선', 3.6e27, 1.58, 1.25e24],
    /* 10 Aircraft */
    ['drone', 'air', '🛸', 'Drone', '드론', 1.4e28, 1.58, 4.8e24],
    ['helicopter', 'air', '🚁', 'Helicopter', '헬리콥터', 5.6e28, 1.59, 1.8e25],
    ['fighter-jet', 'air', '✈️', 'Fighter Jet', '전투기', 2.2e29, 1.59, 7e25],
    ['rocket', 'air', '🚀', 'Rocket', '로켓', 9e29, 1.6, 2.8e26],
    /* 11 Energy */
    ['solar-panel', 'energy', '🔆', 'Solar Panel', '태양광 패널', 1.2e30, 1.6, 3.8e27],
    ['wind-turbine', 'energy', '🌬️', 'Wind Turbine', '풍력 터빈', 5e30, 1.6, 1.5e28],
    ['hydro-dam', 'energy', '💧', 'Hydro Dam', '수력 댐', 2e31, 1.61, 6e28],
    ['nuclear-reactor', 'energy', '☢️', 'Nuclear Reactor', '원자로', 8e31, 1.61, 2.4e29],
    ['fusion-plant', 'energy', '⚛️', 'Fusion Plant', '핵융합 발전소', 3.2e32, 1.62, 9.5e29],
    /* 12 Computing & AI */
    ['server-rack', 'computing', '🗄️', 'Server Rack', '서버 랙', 1.3e33, 1.62, 3.6e30],
    ['supercomputer', 'computing', '🖥️', 'Supercomputer', '슈퍼컴퓨터', 5.2e33, 1.63, 1.4e31],
    ['ai-core', 'computing', '🧠', 'AI Core', 'AI 코어', 2.1e34, 1.63, 5.5e31],
    ['quantum-computer', 'computing', '💠', 'Quantum Computer', '양자 컴퓨터', 8.5e34, 1.64, 2.2e32],
    /* 13 Spaceflight & Satellites */
    ['satellite', 'spaceflight', '🛰️', 'Satellite', '인공위성', 3.4e35, 1.64, 8.5e32],
    ['orbital-station', 'spaceflight', '🛰️', 'Orbital Station', '궤도 정거장', 1.4e36, 1.65, 3.4e33],
    ['lunar-lander', 'spaceflight', '🌕', 'Lunar Lander', '달 착륙선', 5.6e36, 1.65, 1.3e34],
    ['mars-rover', 'spaceflight', '🔴', 'Mars Rover', '화성 탐사차', 2.2e37, 1.66, 5.2e34],
    ['starship', 'spaceflight', '🚀', 'Starship', '스타십', 9e37, 1.66, 2.1e35],
    /* 14 Spaceship Series (one-time multipliers) */
    ['experimental-shuttle', 'spaceships', '🚀', 'Experimental Shuttle', '실험용 셔틀', 6e11, 4, 0, { mult: 2, maxOwned: 1, desc: 'A prototype testing the boundaries of flight. x2 ALL clicks!', descKo: '비행의 한계를 시험하는 시제기. 모든 클릭 ×2!' }],
    ['orbital-shuttle', 'spaceships', '🛸', 'Orbital Shuttle', '궤도 셔틀', 7e12, 4, 0, { mult: 2, maxOwned: 1, desc: 'Built for orbital missions. x2 ALL clicks!', descKo: '궤도 임무를 위해 만들어진 셔틀. 모든 클릭 ×2!' }],
    ['adv-space-shuttle', 'spaceships', '🛸', 'Advanced Space Shuttle', '최신형 셔틀', 8e13, 4, 0, { mult: 2, maxOwned: 1, desc: 'An advanced shuttle. x2 ALL clicks!', descKo: '최신형 셔틀. 모든 클릭 ×2!' }],
    ['interstellar-starship', 'spaceships', '🌠', 'Interstellar Starship', '성간 우주선', 1e16, 4, 0, { mult: 3, maxOwned: 1, desc: 'An interstellar starship traversing galaxies. x3 ALL clicks!', descKo: '은하를 가로지르는 성간 우주선. 모든 클릭 ×3!' }],
    ['galactic-cruiser', 'spaceships', '🚀', 'Galactic Cruiser', '은하 순양함', 4e38, 1.67, 8.5e35],
    ['warp-dreadnought', 'spaceships', '🛸', 'Warp Dreadnought', '워프 드레드노트', 1.6e39, 1.68, 3.4e36],
    /* 15 Quantum & Theoretical Tech */
    ['qubit', 'quantum', '🔷', 'Qubit', '큐비트', 6.4e39, 1.68, 1.35e37],
    ['entangled-pair', 'quantum', '🔗', 'Entangled Pair', '얽힌 쌍', 2.5e40, 1.69, 5.2e37],
    ['quantum-gate', 'quantum', '🚪', 'Quantum Gate', '양자 게이트', 1e41, 1.69, 2.1e38],
    ['singularity-engine', 'quantum', '🌀', 'Quantum Singularity Engine', '양자 특이점 엔진', 4e41, 1.7, 8.4e38],
    ['antimatter-battery', 'quantum', '🔋', 'Antimatter Battery', '반물질 배터리', 1.6e42, 1.7, 3.3e39],
    /* 16 Cosmic Phenomena */
    ['asteroid', 'cosmic', '☄️', 'Asteroid', '소행성', 6.4e42, 1.7, 1.3e40],
    ['comet', 'cosmic', '🌠', 'Comet', '혜성', 2.5e43, 1.71, 5.1e40],
    ['nebula', 'cosmic', '🌌', 'Nebula', '성운', 1e44, 1.71, 2e41],
    ['supernova', 'cosmic', '💥', 'Supernova', '초신성', 4e44, 1.72, 8.2e41],
    ['black-hole', 'cosmic', '🕳️', 'Black Hole', '블랙홀', 1.6e45, 1.72, 3.3e42],
    /* 17 Deep Sea Expedition */
    ['abyssal-diving-bell', 'deepsea', '🔔', 'Abyssal Diving Bell', '심해 잠수 종', 6.4e45, 1.72, 1.3e43],
    ['hydrothermal-vent', 'deepsea', '♨️', 'Hydrothermal Vent', '열수 분출구', 2.5e46, 1.73, 5.1e43],
    ['bioluminescent-jelly', 'deepsea', '🪼', 'Bioluminescent Jelly', '발광 해파리', 1e47, 1.73, 2e44],
    ['bathyscaphe', 'deepsea', '🛸', 'Bathyscaphe', '바티스카프', 4e47, 1.74, 8.2e44],
    ['atlantis-reactor', 'deepsea', '🔱', 'Atlantis Reactor', '아틀란티스 원자로', 1.6e48, 1.74, 3.3e45],
    ['hadal-engine', 'deepsea', '🌊', 'Hadal Engine', '극해 엔진', 6.4e48, 1.75, 1.3e46]
  ];

  /* derive CPS from cost ÷ era payback */
  var ERA_COUNTS = {}, ERA_SEEN = {};
  RAW.forEach(function (r) { ERA_COUNTS[r[1]] = (ERA_COUNTS[r[1]] || 0) + 1; });
  var CATALOG = RAW.map(function (r) {
    var id = r[0], era = r[1], icon = r[2], en = r[3], ko = r[4], rawCost = r[5], scale = r[6], o = r[8] || {};
    var costN = sc(rawCost);
    if (o.mult) return { id: id, era: era, icon: icon, en: en, ko: ko, cost: costN, scale: scale, cps: 0,
      mult: o.mult, maxOwned: 1, manual: 0, desc: o.desc || '', descEn: o.desc || '', descKo: o.descKo || '' };
    var idx = ERA_SEEN[era] || 0; ERA_SEEN[era] = idx + 1;
    var cnt = ERA_COUNTS[era] || 1;
    var fan = 0.75 + 0.55 * (cnt > 1 ? idx / (cnt - 1) : 0);
    var payback = (ERA_PAYBACK[era] || 300) * fan * PAYBACK_MULT;
    var cps = costN / payback;
    // 3 significant digits
    var mag = Math.pow(10, Math.floor(Math.log10(cps)) - 2);
    cps = Math.round(cps / mag) * mag;
    return { id: id, era: era, icon: icon, en: en, ko: ko, cost: costN, scale: scale, cps: cps,
      mult: 0, maxOwned: 1e9, manual: 0, payback: payback, desc: '', descEn: '' };
  });

  /* Era-fitting prices for the one-time multiplier items (the base costs for
     Bullet/Torpedo/Shuttles belong to a different cost ladder; these land each
     one inside its own era so it can't be bought 10 eras early). Final-scale values. */
  var COST_FIX = {
    'heavy-tank': sc(1.5e9), 'bullet-storm': 2.5e5, 'torpedo': 2.5e15,
    'experimental-shuttle': 1.5e21, 'orbital-shuttle': 6e21, 'adv-space-shuttle': 1.5e22, 'interstellar-starship': 8e22
  };
  CATALOG.forEach(function (c) { if (COST_FIX[c.id] !== undefined) c.cost = COST_FIX[c.id]; });
  var CATALOG_MAP = {};
  CATALOG.forEach(function (c) { CATALOG_MAP[c.id] = c; });
  /* era unlock threshold = 22% of the era's cheapest item cost (Stone Age always open) */
  ERAS.forEach(function (e) {
    if (e.id === 'stone') { e.unlockAt = 0; return; }
    var min = Infinity;
    CATALOG.forEach(function (c) { if (c.era === e.id && !c.mult && c.cost < min) min = c.cost; });
    e.unlockAt = isFinite(min) ? Math.floor(min * 0.22) : 0;
  });
  var ERA_MAP = {};
  ERAS.forEach(function (e) { ERA_MAP[e.id] = e; });

  /* ── Epics: one-time permanent milestone multipliers ────────────────────── */
  var EPICS = [
    { id: 'first-spark', icon: '🔥', en: 'The First Spark', ko: '최초의 불꽃', cost: 1e5, mult: 2, desc: 'The spark that started everything. x2 all CPS forever.', descKo: '모든 것을 시작한 불꽃. 모든 CPS 영구 ×2.' },
    { id: 'sound-barrier', icon: '✈️', en: 'Sound Barrier', ko: '음속 돌파', cost: 1e7, mult: 2, desc: 'Break the sound barrier. x2 all CPS forever.', descKo: '음속을 돌파하라. 모든 CPS 영구 ×2.' },
    { id: 'birth-of-oceans', icon: '🌊', en: 'The Birth of Oceans', ko: '바다의 탄생', cost: 2e15, mult: 2, desc: 'The first rains fall. x2 all CPS forever.', descKo: '최초의 비가 내린다. 모든 CPS 영구 ×2.' },
    { id: 'first-orbit', icon: '🛰️', en: 'First Orbit', ko: '최초의 궤도', cost: 2e21, mult: 2, desc: 'Round and round the blue marble. x2 all CPS forever.', descKo: '푸른 구체를 빙글빙글. 모든 CPS 영구 ×2.' },
    { id: 'quantum-singularity', icon: '🌀', en: 'Quantum Singularity', ko: '양자 특이점', cost: 6e22, mult: 2, desc: 'A point where physics folds. x2 all CPS forever.', descKo: '물리학이 접히는 한 점. 모든 CPS 영구 ×2.' },
    { id: 'leviathan', icon: '🐋', en: 'The Leviathan', ko: '레비아탄', cost: 8e25, mult: 2, desc: 'The deep wakes up. x2 all CPS forever.', descKo: '심연이 깨어난다. 모든 CPS 영구 ×2.' },
    { id: 'abyssal-core', icon: '🔱', en: 'Abyssal Core', ko: '심연의 핵', cost: 4e26, mult: 2, desc: 'The heart of the hadal zone. x2 all CPS forever.', descKo: '극해대의 심장. 모든 CPS 영구 ×2.' },
    { id: 'white-hole-horizon', icon: '⚪', en: 'White Hole Horizon', ko: '화이트홀 지평선', cost: 8e26, mult: 2, desc: 'Time pours out. x2 all CPS forever.', descKo: '시간이 흘러넘친다. 모든 CPS 영구 ×2.' },
    { id: 'big-bang', icon: '💥', en: 'The Big Bang', ko: '빅뱅', cost: 2e27, mult: 3, desc: 'Everything, from nothing. x3 all CPS forever.', descKo: '무에서 유로, 모든 것. 모든 CPS 영구 ×3.' }
  ];
  var EPICS_MAP = {};
  EPICS.forEach(function (e) { EPICS_MAP[e.id] = e; });

  /* ── Stardust Universe ──────────────────────────────────────────────────── */
  var STARDUST_UNLOCK = 1e21; // lifetimeScore needed to open the wormhole (late game — #14205 balance)
  var STARDUST_GENS = [
    { id: 'dust-collector', icon: '🛰️', en: 'Dust Collector', ko: '우주먼지 수집기', cost: 15, rate: 0.1 },
    { id: 'comet-net', icon: '🪄', en: 'Comet Net', ko: '혜성 그물', cost: 100, rate: 1 },
    { id: 'asteroid-drill', icon: '⛏️', en: 'Asteroid Drill', ko: '소행성 드릴', cost: 1100, rate: 8 },
    { id: 'nebula-harvester', icon: '🌀', en: 'Nebula Harvester', ko: '성운 수확기', cost: 12000, rate: 47 },
    { id: 'pulsar-dynamo', icon: '🪩', en: 'Pulsar Dynamo', ko: '펄서 발전기', cost: 130000, rate: 260 },
    { id: 'stellar-nursery', icon: '⭐', en: 'Stellar Nursery', ko: '별의 요람', cost: 1400000, rate: 1400 },
    { id: 'dyson-swarm', icon: '🔆', en: 'Dyson Swarm', ko: '다이슨 스웜', cost: 2e7, rate: 7800 },
    { id: 'quasar-engine', icon: '🌌', en: 'Quasar Engine', ko: '퀘이사 엔진', cost: 3.3e8, rate: 44000 },
    { id: 'galaxy-loom', icon: '🕸️', en: 'Galaxy Loom', ko: '은하 베틀', cost: 5.1e9, rate: 260000 },
    { id: 'bigbang-reactor', icon: '💥', en: 'Big Bang Reactor', ko: '빅뱅 원자로', cost: 7.5e10, rate: 1600000 }
  ];
  var STARDUST_UPGRADES = [
    { id: 'resonance', icon: '🔮', en: 'Resonance', ko: '공명', cost: 250, growth: 1.5, max: 20, currency: 'stardust',
      descEn: 'Boost Home Universe CPS (auto & manual) with diminishing returns. Max 20 levels, x3 total.',
      descKo: '홈 유니버스 CPS(자동·수동)를 체감형으로 강화합니다. 최대 20레벨, 합계 ×3.' },
    { id: 'hyperdrive', icon: '🚀', en: 'Hyperdrive', ko: '하이퍼드라이브', cost: 1000, growth: 2.5, max: 10, currency: 'stardust',
      descEn: 'Boost Stardust generator output with diminishing returns. Max 10 levels, x2 total.',
      descKo: '스타더스트 생성기 생산량을 체감형으로 강화합니다. 최대 10레벨, 합계 ×2.' },
    { id: 'tap', icon: '👆', en: 'Stardust Tap', ko: '스타더스트 탭', cost: 100, growth: 6, max: 30, currency: 'stardust',
      descEn: 'A heavier key. Stardust per press x2 per level.',
      descKo: '더 묵직한 키. 레벨당 클릭 스타더스트 ×2.' },
    { id: 'lens', icon: '🔭', en: 'Gravity Lens', ko: '중력 렌즈', cost: 1000, growth: 3, max: 20, currency: 'stardust',
      descEn: 'Each press also collects 1% of your Stardust per sec, per level.',
      descKo: '레벨당 클릭 시 초당 스타더스트의 1%를 추가로 획득합니다.' },
    { id: 'forge', icon: '🔥', en: 'Star Forge', ko: '별의 용광로', cost: 50000, growth: 4, max: 20, currency: 'score',
      descEn: 'Optional: spend Home score for +5% Stardust output per level. Max 20 levels (x2).',
      descKo: '선택: 홈 점수로 레벨당 스타더스트 생산량 +5%. 최대 20레벨 (×2).' },
    { id: 'skillHaste', icon: '⏱️', en: 'Skill Haste', ko: '스킬 가속', cost: 600, growth: 3, max: 10, currency: 'stardust',
      descEn: 'Active skill cooldowns -5% per level (max -50%).',
      descKo: '활성 스킬 재사용 대기시간 레벨당 -5% (최대 -50%).' },
    { id: 'skillDuration', icon: '⌛', en: 'Skill Mastery', ko: '스킬 숙련', cost: 900, growth: 3, max: 10, currency: 'stardust',
      descEn: 'Active skill durations +10% per level (max +100%).',
      descKo: '활성 스킬 지속 시간 레벨당 +10% (최대 +100%).' },
    { id: 'holdTap', icon: '👆', en: 'Hold-to-Tap', ko: '길게 눌러 탭', cost: 4000, growth: 1, max: 1, currency: 'stardust',
      descEn: 'Accessibility: hold the Spacebar to auto-tap at 6 CPS (slower than real tapping).',
      descKo: '접근성: 스페이스바를 길게 누르면 초당 6회 자동 탭 (실제 탭보다 느림).' },
    { id: 'autobuy', icon: '🤖', en: 'Auto-Buyer Bot', ko: '자동 구매 봇', cost: 25000, growth: 1, max: 1, currency: 'stardust',
      descEn: 'Unlock a bot that buys the cheapest affordable home item every 3s, keeping your reserve % (Settings).',
      descKo: '3초마다 가장 싼 홈 아이템을 자동 구매하는 봇을 해금합니다 (설정의 예비 점수 % 유지).' },
    { id: 'ptTap', icon: '👊', en: 'Prestige Path · Active Tapper', ko: '환생 경로 · 액티브 태퍼', cost: 2000, growth: 2.2, max: 10, currency: 'stardust',
      descEn: 'Prestige Skill Tree: +10% manual CPS per level (requires Prestige 1+).',
      descKo: '환생 스킬 트리: 레벨당 수동 CPS +10% (환생 1회 이상 필요).' },
    { id: 'ptIdle', icon: '🏰', en: 'Prestige Path · Idle Empire', ko: '환생 경로 · 유휴 제국', cost: 2000, growth: 2.2, max: 10, currency: 'stardust',
      descEn: 'Prestige Skill Tree: +10% auto CPS per level (requires Prestige 1+).',
      descKo: '환생 스킬 트리: 레벨당 자동 CPS +10% (환생 1회 이상 필요).' },
    { id: 'ptStar', icon: '✨', en: 'Prestige Path · Stardust Miner', ko: '환생 경로 · 스타더스트 광부', cost: 2500, growth: 2.2, max: 10, currency: 'stardust',
      descEn: 'Prestige Skill Tree: +8% Stardust output per level (requires Prestige 1+).',
      descKo: '환생 스킬 트리: 레벨당 스타더스트 생산량 +8% (환생 1회 이상 필요).' },
    { id: 'ptEvent', icon: '🎉', en: 'Prestige Path · Event Hunter', ko: '환생 경로 · 이벤트 헌터', cost: 2500, growth: 2.2, max: 10, currency: 'stardust',
      descEn: 'Prestige Skill Tree: +10% event currency & +5% offline gain per level (requires Prestige 1+).',
      descKo: '환생 스킬 트리: 레벨당 이벤트 재화 +10%, 오프라인 수익 +5% (환생 1회 이상 필요).' }
  ];
  function skillHasteMult(lvl) { return Math.max(0.5, 1 - 0.05 * Math.max(0, Math.min(10, lvl || 0))); }
  function skillDurationMult(lvl) { return 1 + 0.10 * Math.max(0, Math.min(10, lvl || 0)); }
  function milestoneCount(owned) { var n = 0; for (var i = 0; i < MILESTONES.length; i++) if ((owned || 0) >= MILESTONES[i]) n++; return n; }
  function milestoneMult(owned) { return 1 + MILESTONE_BONUS * milestoneCount(owned); }

  function resonanceMult(level, cap, maxMult) {
    cap = (typeof cap === 'number' && cap >= 1) ? cap : 20; maxMult = (typeof maxMult === 'number' && maxMult >= 1) ? maxMult : 3;
    var t = Math.max(0, Math.min(cap, level || 0));
    if (cap === 20 && maxMult === 3) return Math.min(3, 1 + 3.8 * t / (18 + t));
    var x = t / cap;
    return Math.min(maxMult, 1 + (maxMult - 1) * (x * 1.25 / (x + 0.25)));
  }
  function hyperdriveMult(level, cap, maxMult) {
    cap = (typeof cap === 'number' && cap >= 1) ? cap : 10; maxMult = (typeof maxMult === 'number' && maxMult >= 1) ? maxMult : 2;
    var t = Math.max(0, Math.min(cap, level || 0));
    if (cap === 10 && maxMult === 2) return Math.min(2, 1 + 2.7 * t / (17 + t));
    var x = t / cap;
    return Math.min(maxMult, 1 + (maxMult - 1) * (x * 1.25 / (x + 0.25)));
  }
  function forgeMult(level) { return 1 + 0.05 * Math.max(0, Math.min(20, level || 0)); }
  function upgradeCost(u, level) {
    if (u.id !== 'resonance') return u.cost * Math.pow(u.growth, level);
    var l = Math.max(0, level || 0);
    return u.cost * Math.pow(1.5, Math.min(l, 5)) * Math.pow(1.8, Math.min(Math.max(l - 5, 0), 10)) * Math.pow(2.2, Math.max(l - 15, 0));
  }

  /* ── Themes (equipped bonus active only while equipped) ─────────────────── */
  function th(id, icon, en, ko, cost, currency, source, bonus, vars, particle, group) {
    return { id: id, icon: icon, en: en, ko: ko, cost: cost, currency: currency || 'score', source: source || 'shop',
      bonus: bonus || 0, vars: vars, particle: particle || 'none', group: group || 'special' };
  }
  var THEMES = [
    th('default', '🏠', 'Basic Room', '기본 방', 0, 'score', 'default', 0, { bg1: '#eef2f6', bg2: '#d7e0ea', panel: '#ffffff', accent: '#2f7d32', accent2: '#7ac77d', text: '#1f2937', bar: '#a9c9a2', bar2: '#3b5d36' }, 'none', 'basic'),
    th('midnight', '🌙', 'Minimal Dark', '미니멀 다크', 0, 'score', 'default', 0.05, { bg1: '#0f1420', bg2: '#1c2333', panel: '#182031', accent: '#6ea8ff', accent2: '#3b82f6', text: '#e6edf7', bar: '#2b3a55', bar2: '#16223a' }, 'stars', 'basic'),
    th('light', '☀️', 'Minimal Light', '미니멀 라이트', 1500, 'score', 'shop', 0.05, { bg1: '#fafafa', bg2: '#e9eef5', panel: '#ffffff', accent: '#2563eb', accent2: '#60a5fa', text: '#111827', bar: '#c7d7f2', bar2: '#33568c' }, 'none', 'basic'),
    th('nebula', '🌌', 'Nebula Drift', '성운 표류', 20000, 'score', 'shop', 0.10, { bg1: '#160b2e', bg2: '#34125c', panel: '#22124a', accent: '#c084fc', accent2: '#7c3aed', text: '#f3e8ff', bar: '#5b3a94', bar2: '#241243' }, 'stars', 'special'),
    th('deep-ocean', '🌊', 'Deep Ocean', '심해', 150000, 'score', 'shop', 0.12, { bg1: '#041c2c', bg2: '#0b3d5c', panel: '#082a40', accent: '#38bdf8', accent2: '#0ea5e9', text: '#e0f2fe', bar: '#1f5d7d', bar2: '#06263a' }, 'bubbles', 'special'),
    th('school', '🏫', 'School Season', '학교 시즌', 40000, 'score', 'shop', 0.10, { bg1: '#fef9e7', bg2: '#fde68a', panel: '#fffdf5', accent: '#d97706', accord: '#f59e0b', accent2: '#f59e0b', text: '#3f2d0b', bar: '#f6d78b', bar2: '#8a5a12' }, 'leaves', 'season'),
    th('spring', '🌸', 'Spring Blossom', '봄 벚꽃', 60000, 'score', 'shop', 0.10, { bg1: '#fff1f5', bg2: '#ffd6e5', panel: '#fffafc', accent: '#db2777', accent2: '#f472b6', text: '#4a1d33', bar: '#f9c5d9', bar2: '#9d2a5c' }, 'leaves', 'season'),
    th('summer', '🏖️', 'Summer Splash', '여름 바다', 120000, 'score', 'shop', 0.12, { bg1: '#e0f7ff', bg2: '#9fe3ff', panel: '#f7fdff', accent: '#0284c7', accent2: '#38bdf8', text: '#0c3550', bar: '#a5def5', bar2: '#0b5d8a' }, 'bubbles', 'season'),
    th('autumn', '🍁', 'Autumn Harvest', '가을 수확', 250000, 'score', 'shop', 0.14, { bg1: '#fff4e6', bg2: '#ffd8a8', panel: '#fffaf3', accent: '#c2410c', accent2: '#fb923c', text: '#4a1f08', bar: '#f3c58e', bar2: '#8a3a10' }, 'leaves', 'season'),
    th('winter', '❄️', 'Winter Wonderland', '겨울 나라', 400000, 'score', 'shop', 0.15, { bg1: '#eef6ff', bg2: '#cfe4ff', panel: '#fbfdff', accent: '#1d4ed8', accent2: '#93c5fd', text: '#12264a', bar: '#bcd7f7', bar2: '#234a8f' }, 'snow', 'season'),
    th('halloween', '🎃', 'Halloween Night', '할로윈 밤', 800000, 'score', 'shop', 0.18, { bg1: '#1a0f00', bg2: '#3d1e00', panel: '#271503', accent: '#f97316', accent2: '#a855f7', text: '#ffedd5', bar: '#7c3a12', bar2: '#2c1602' }, 'bats', 'season'),
    th('christmas', '🎄', 'Christmas Room', '크리스마스 룸', 1500000, 'score', 'shop', 0.20, { bg1: '#4a0d12', bg2: '#14532d', panel: '#3a1218', accent: '#fbbf24', accent2: '#ef4444', text: '#fff7ed', bar: '#7f1d1d', bar2: '#14532d' }, 'snow', 'season'),
    th('new-year', '🎆', 'Midnight Fireworks 2027', '자정의 불꽃놀이 2027', 2027, 'score', 'shop', 0.10, { bg1: '#120a2a', bg2: '#3b0d4e', panel: '#1d1238', accent: '#facc15', accent2: '#f472b6', text: '#fef9c3', bar: '#5b2b7a', bar2: '#22103e' }, 'stars', 'event'),
    th('lucky-animal', '🐐', 'Lucky Goat 2027', '행운의 염소 2027', 202700, 'score', 'shop', 0.12, { bg1: '#fff7ed', bg2: '#ffd7c2', panel: '#fffaf5', accent: '#dc2626', accent2: '#f59e0b', text: '#4a1d1d', bar: '#f5b5a1', bar2: '#9b1c1c' }, 'leaves', 'event'),
    th('korea', '🇰🇷', 'South Korea', '대한민국', 5e6, 'score', 'shop', 0.11, { bg1: '#f0f7ff', bg2: '#dbeafe', panel: '#ffffff', accent: '#c81e1e', accent2: '#1d4ed8', text: '#1e293b', bar: '#cdd9f5', bar2: '#1e3a8a' }, 'leaves', 'culture'),
    th('japan', '🇯🇵', 'Beautiful Japan', '아름다운 일본', 5e6, 'score', 'shop', 0.11, { bg1: '#fff5f7', bg2: '#ffe4e6', panel: '#fffdfd', accent: '#be123c', accent2: '#1e3a8a', text: '#3b1d26', bar: '#f6c9d2', bar2: '#7f1d3a' }, 'leaves', 'culture'),
    th('usa', '🇺🇸', 'United States', '미국', 5e6, 'score', 'shop', 0.11, { bg1: '#eff6ff', bg2: '#dbeafe', panel: '#ffffff', accent: '#1d4ed8', accent2: '#dc2626', text: '#1f2937', bar: '#c7d8f6', bar2: '#1e3a8a' }, 'stars', 'culture'),
    th('spain', '🇪🇸', 'Spain', '스페인', 5e6, 'score', 'shop', 0.11, { bg1: '#fff7ed', bg2: '#fed7aa', panel: '#fffbf5', accent: '#c2410c', accent2: '#b91c1c', text: '#431407', bar: '#f6c28b', bar2: '#9a3412' }, 'none', 'culture'),
    th('argentina', '🇦🇷', 'Argentina', '아르헨티나', 5e6, 'score', 'shop', 0.11, { bg1: '#eff6ff', bg2: '#bfdbfe', panel: '#fbfdff', accent: '#0284c7', accent2: '#facc15', text: '#0c2d48', bar: '#bcd9f7', bar2: '#075985' }, 'none', 'culture'),
    th('mexico', '🇲🇽', 'Mexico', '멕시코', 5e6, 'score', 'shop', 0.11, { bg1: '#f0fdf4', bg2: '#bbf7d0', panel: '#fbfffc', accent: '#15803d', accent2: '#dc2626', text: '#14532d', bar: '#b5e7c3', bar2: '#166534' }, 'none', 'culture'),
    th('stardust-nebula', '✨', 'Stardust Nebula', '스타더스트 성운', 0, 'stardust', 'task', 0.05, { bg1: '#0b0720', bg2: '#2a155e', panel: '#1b1140', accent: '#ffd66b', accent2: '#6ee7ff', text: '#efe9ff', bar: '#5b43b8', bar2: '#1b1140' }, 'stars', 'event'),
    th('admin-gold', '👑', 'Head Chef', '헤드 셰프', 0, 'score', 'admin', 0.25, { bg1: '#1c1405', bg2: '#4a3406', panel: '#2a1f07', accent: '#fbbf24', accent2: '#f59e0b', text: '#fff7d6', bar: '#8a6a1a', bar2: '#2e2105' }, 'stars', 'admin'),
    th('contrast', '◼️', 'High Contrast', '고대비 다크', 2500, 'score', 'shop', 0.06, { bg1: '#000000', bg2: '#111111', panel: '#0a0a0a', accent: '#ffe600', accent2: '#00e5ff', text: '#ffffff', bar: '#333333', bar2: '#000000' }, 'none', 'basic'),
    th('eink', '📄', 'Minimal E-Ink', '미니멀 이잉크', 12000, 'score', 'shop', 0.06, { bg1: '#ffffff', bg2: '#f4f4f4', panel: '#ffffff', accent: '#111111', accent2: '#555555', text: '#000000', bar: '#d0d0d0', bar2: '#222222' }, 'none', 'basic'),
    th('terminal', '🖥️', 'Retro Terminal', '레트로 터미널', 24000, 'score', 'shop', 0.08, { bg1: '#020a02', bg2: '#041404', panel: '#031003', accent: '#22ff55', accent2: '#00aa33', text: '#b6ffc4', bar: '#1c5b2a', bar2: '#021a06' }, 'none', 'culture'),
    th('exam', '📚', 'Exam Study Break', '시험 공부 휴식', 35000, 'score', 'shop', 0.09, { bg1: '#f6f0ff', bg2: '#e6dcff', panel: '#fbf8ff', accent: '#7c5cff', accent2: '#a78bfa', text: '#2e2350', bar: '#d8ccf7', bar2: '#4c3a99' }, 'leaves', 'season'),
    th('rain', '🌧️', 'Cozy Rainy Window', '비 오는 창가', 45000, 'score', 'shop', 0.09, { bg1: '#1b2a3a', bg2: '#2f4a63', panel: '#22384d', accent: '#8fc7ff', accent2: '#5aa9e6', text: '#e7f2ff', bar: '#3f5f7d', bar2: '#15242f' }, 'rain', 'special'),
    th('hanok', '🏮', 'Korean Traditional', '한옥 · 단청', 55000, 'score', 'shop', 0.10, { bg1: '#fdf6ec', bg2: '#f3e2c7', panel: '#fffaf0', accent: '#b4232b', accent2: '#1f7a6b', text: '#3b2414', bar: '#e6c9a1', bar2: '#7a2b1c' }, 'leaves', 'culture'),
    th('blossom', '🌸', 'Spring Cherry Blossom', '봄 벚꽃', 75000, 'score', 'shop', 0.11, { bg1: '#fff5f8', bg2: '#ffd9e8', panel: '#fffbfd', accent: '#e11d74', accent2: '#fb7fb4', text: '#4a1834', bar: '#f7c3d8', bar2: '#a0215e' }, 'leaves', 'event'),
    th('matrix', '🟩', 'Matrix Rain', '매트릭스 레인', 80000, 'score', 'shop', 0.11, { bg1: '#000800', bg2: '#001a06', panel: '#02140a', accent: '#00ff6a', accent2: '#00b34a', text: '#c8ffd8', bar: '#0f4a25', bar2: '#001a08' }, 'matrix', 'special'),
    th('pixel', '🕹️', 'Pixel Arcade', '픽셀 아케이드', 90000, 'score', 'shop', 0.12, { bg1: '#1a1030', bg2: '#2d1b57', panel: '#221545', accent: '#ffd23f', accent2: '#ff4d6d', text: '#fff1d6', bar: '#5a3d9c', bar2: '#160d2b' }, 'stars', 'culture'),
    th('glass', '🫧', 'Liquid Glass', '리퀴드 글래스', 180000, 'score', 'shop', 0.13, { bg1: '#dff3ff', bg2: '#c4d9ff', panel: '#f4f9ff', accent: '#3b82f6', accent2: '#8b5cf6', text: '#13223f', bar: '#c7dcff', bar2: '#3d5a99' }, 'bubbles', 'special'),
    th('rgb', '🌈', 'RGB Mechanical Keyboard', 'RGB 기계식 키보드', 220000, 'score', 'shop', 0.14, { bg1: '#0b0b16', bg2: '#191933', panel: '#141428', accent: '#ff5ce1', accent2: '#5cf2ff', text: '#f4f2ff', bar: '#34346b', bar2: '#10101f' }, 'stars', 'special'),
    th('eclipse', '🌘', 'Blood Moon Eclipse', '블러드 문 이클립스', 300000, 'score', 'shop', 0.16, { bg1: '#12040a', bg2: '#42090f', panel: '#1e080d', accent: '#ff5a3c', accent2: '#ffb347', text: '#ffe9e1', bar: '#5c1b1b', bar2: '#1f0508' }, 'stars', 'event')
  ];
  var THEMES_MAP = {};
  THEMES.forEach(function (t) { THEMES_MAP[t.id] = t; });

  /* ── Tasks ──────────────────────────────────────────────────────────────── */
  function tk(id, category, icon, en, ko, goalType, goalValue, rewardType, rewardValue, extra) {
    return Object.assign({ id: id, category: category, icon: icon, en: en, ko: ko, goalType: goalType, goalValue: goalValue,
      rewardType: rewardType, rewardValue: rewardValue }, extra || {});
  }
  var TASKS = [
    tk('first-100-clicks', 'regular', '👆', 'Warm Fingers', '손 풀기', 'totalClicks', 100, 'score', 500),
    tk('click-1000', 'regular', '💪', 'Thousand Taps', '천 번의 탭', 'totalClicks', 1000, 'cps_bonus', 0.02),
    tk('reach-10k', 'regular', '🌱', 'Getting Started', '시작이 반', 'lifetime', 1e4, 'score', 2500),
    tk('reach-1m', 'regular', '📈', 'Millionaire', '백만장자', 'lifetime', 1e6, 'cps_bonus', 0.03),
    tk('reach-100m', 'regular', '🚀', 'Speedrunner', '스피드러너', 'lifetime', 1e8, 'cps_bonus', 0.05),
    tk('own-10-items', 'regular', '🧺', 'Collector', '수집가', 'ownedCount', 10, 'score', 1000),
    tk('own-100-items', 'regular', '🏬', 'Hoarder', '비축왕', 'ownedCount', 100, 'cps_bonus', 0.02),
    tk('first-epic', 'regular', '🏆', 'First Spark', '첫 불꽃', 'epics', 1, 'score', 2000),
    tk('all-epics', 'regular', '👑', 'Trophy Master', '트로피 마스터', 'epics', 9, 'cps_bonus', 0.05),
    tk('open-stardust', 'regular', '🌌', 'Wormhole Traveler', '웜홀 여행자', 'stardustUnlocked', 1, 'stardust', 250),
    tk('stardust-1k', 'regular', '✨', 'Stardust Collector', '별가루 수집가', 'lifetimeStardust', 1000, 'stardust', 500),
    tk('prestige-1', 'regular', '🔄', 'Reborn', '환생', 'prestiges', 1, 'cps_bonus', 0.05),
    tk('streak-3', 'regular', '📅', 'Three-Day Streak', '3일 연속', 'streak', 3, 'cps_bonus', 0.02),
    tk('buy-5-themes', 'regular', '🎨', 'Theme Hunter', '테마 헌터', 'themeCount', 5, 'score', 5000),
    tk('ny-2027-single', 'limited', '🎉', 'Midnight Countdown', '자정 카운트다운', 'totalClicks', 2027, 'score', 20270, { expiresAt: '2027-03-01T00:00:00Z' }),
    tk('ny-2027-goat', 'limited', '🐐', 'Year of the Goat', '염소의 해', 'lifetime', 2e6, 'eventCurrency', 20, { expiresAt: '2027-03-01T00:00:00Z' }),
    tk('daily-clicks', 'repeatable', '🔁', 'Daily Grind', '일일 클릭', 'sessionClicks', 200, 'score', 1500, { cooldownMs: 86400000 }),
    tk('daily-fever', 'repeatable', '🔥', 'Daily Fever', '일일 피버', 'sessionClicks', 500, 'cps_bonus', 0.01, { cooldownMs: 86400000 }),
    tk('weekly-clicks', 'weekly', '🗓️', 'Weekly Grind', '주간 클릭', 'sessionClicks', 1500, 'stardust', 200, { cooldownMs: 604800000 }),
    tk('weekly-burst', 'weekly', '⚡', 'Weekly Burst', '주간 버스트', 'best10sBurst', 7, 'score', 500000, { cooldownMs: 604800000 })
  ];
  var TASKS_MAP = {};
  TASKS.forEach(function (t) { TASKS_MAP[t.id] = t; });

  /* ── Achievements ───────────────────────────────────────────────────────── */
  var ACHIEVEMENTS = [
    { id: 'first-click', icon: '👋', en: 'First Click', ko: '첫 클릭', type: 'totalClicks', value: 1 },
    { id: 'clicks-1k', icon: '🖐️', en: '1,000 Clicks', ko: '1,000 클릭', type: 'totalClicks', value: 1000 },
    { id: 'clicks-100k', icon: '🦾', en: '100,000 Clicks', ko: '100,000 클릭', type: 'totalClicks', value: 100000 },
    { id: 'life-10k', icon: '💯', en: '10K Lifetime', ko: '누적 10K', type: 'lifetime', value: 1e4 },
    { id: 'life-1m', icon: '🌟', en: '1M Lifetime', ko: '누적 1M', type: 'lifetime', value: 1e6 },
    { id: 'life-1b', icon: '🌠', en: '1B Lifetime', ko: '누적 1B', type: 'lifetime', value: 1e9 },
    { id: 'own-50', icon: '🧺', en: '50 Items Owned', ko: '아이템 50개', type: 'ownedCount', value: 50 },
    { id: 'epic-1', icon: '🏆', en: 'First Epic', ko: '첫 에픽', type: 'epics', value: 1 },
    { id: 'universe', icon: '🌌', en: 'Stardust Explorer', ko: '스타더스트 탐험가', type: 'stardustUnlocked', value: 1 },
    { id: 'theme-1', icon: '🎨', en: 'Theme Hopper', ko: '테마 홉퍼', type: 'themeCount', value: 2 },
    { id: 'prestige-1', icon: '🔄', en: 'Reborn Once', ko: '첫 환생', type: 'prestiges', value: 1 },
    { id: 'burst-10', icon: '⚡', en: '10 CPS Burst', ko: '10 CPS 돌파', type: 'best10sBurst', value: 10 },
    { id: 'combo-50', icon: '🔥', en: '50 Combo', ko: '50 콤보', type: 'manual', value: 50 },
    { id: 'combo-100', icon: '💥', en: '100 Combo', ko: '100 콤보', type: 'manual', value: 100 },
    { id: 'combo-250', icon: '🌋', en: '250 Combo', ko: '250 콤보', type: 'manual', value: 250 },
    { id: 'combo-500', icon: '☄️', en: '500 Combo', ko: '500 콤보', type: 'manual', value: 500 },
    { id: 'secret-midnight', icon: '🕛', en: 'Midnight Tapper', ko: '자정의 타자', type: 'manual', value: 1, secret: true },
    { id: 'secret-1234', icon: '🔢', en: 'Exactly 1,234', ko: '정확히 1,234', type: 'manual', value: 1, secret: true },
    { id: 'secret-konami', icon: '🎮', en: 'Konami Coder', ko: '코나미 코더', type: 'manual', value: 1, secret: true },
    { id: 'secret-theme10', icon: '🎨', en: 'Theme Flipper', ko: '테마 플리퍼', type: 'manual', value: 1, secret: true }
  ];

  /* ── Speedrun goals ─────────────────────────────────────────────────────── */
  var SPEEDRUN_GOALS = [
    { key: '1K', value: 1e3 }, { key: '10K', value: 1e4 }, { key: '100K', value: 1e5 }, { key: '1M', value: 1e6 },
    { key: '10M', value: 1e7 }, { key: '100M', value: 1e8, target: true }, { key: '1B', value: 1e9 },
    { key: '1T', value: 1e12 }, { key: '1Qa', value: 1e15 }, { key: '1Qi', value: 1e18 },
    { key: '1Sx', value: 1e21 }, { key: '1Sp', value: 1e24 }, { key: '1Oc', value: 1e27 }
  ];

  var CHANGELOG = [
    { v: '1.1.0', at: '2026-12-27', items: [
      '500-idea upgrade: Active Skills, milestone bonuses, synergies, Prestige Skill Tree, Supernova prestige, Challenge Runs and a Pet companion.',
      'Admin Panel is now 100% English, with a global Ctrl/Cmd+K command palette, User Groups/Tags, bulk dry-run preview, redemption codes, tournaments, polls, inbox, feedback tickets and a live changelog editor.',
      'New themes (High Contrast, Retro Terminal, Korean Traditional, Matrix Rain, RGB Keyboard and more), sound packs, Korean large-number notation (만/억/조/경/해) and mobile/tablet layout polish.',
      'Hardened Firebase rules: write-once redeem claims, locked admin flags, per-user overrides and full admin-only paths.'
    ], itemsKo: [
      '500가지 아이디어 업그레이드: 액티브 스킬, 보유 마일스톤 보너스, 시너지, 환생 스킬 트리, 슈퍼노바 환생, 챌린지 런, 펫 컴패니언 추가.',
      '관리자 패널 100% 영어화, Ctrl/Cmd+K 커맨드 팔레트, 사용자 그룹·태그, 일괄 작업 미리보기, 교환 코드, 토너먼트, 투표, 쪽지함, 피드백 티켓, 실시간 변경 로그 편집기 추가.',
      '새 테마(고대비, 레트로 터미널, 한옥·단청, 매트릭스 레인, RGB 키보드 등), 사운드 팩, 한국식 큰 수 표기(만/억/조/경/해), 모바일·태블릿 레이아웃 개선.',
      'Firebase 규칙 강화: 1회용 교환 코드, 관리자 플래그 보호, 사용자별 오버라이드, 전체 관리자 전용 경로.'
    ] },
    { v: '1.0.0', at: '2026-12-26', items: [
      'Launch: Spacebar Clicker + Supreme Head-Admin Panel.',
      '17 clicker eras, 9 Epic one-time milestones, Stardust Universe prestige realm.',
      'Admin-created Special/Custom items live in their own shop space (sale / assigned / draft-only).',
      'Periodic RTDB activity sync — default 60 s, configurable live by the admin (10–3600 s).',
      'Harsh Firebase rules: admin-only panel paths, append-only logs, soft-delete only, Console-only roles.'
    ], itemsKo: [
      '출시: 스페이스바 클리커 + 총괄 관리자 패널.',
      '17개 클리커 시대, 9개 에픽 1회성 마일스톤, 스타더스트 유니버스 환생 영역.',
      '관리자가 만든 특별/커스텀 아이템은 상점의 별도 공간에 표시됩니다 (판매 / 할당 / 초안 전용).',
      '주기적 RTDB 활동 동기화 — 기본 60초, 관리자가 실시간 설정 (10~3600초).',
      '엄격한 Firebase 규칙: 관리자 전용 패널 경로, 추가 전용 로그, 소프트 삭제 전용, Console 전용 역할.'
    ] }
  ];

  /* ── i18n (EN / KO). Static labels use t(key); dynamic templates use tr(en, ko). ── */
  var I18N = {
    en: {
      title: 'SPACEBAR CLICKER', tagline: 'Hit your Spacebar to score! Try to score 100M in one hour!',
      cpsAuto: 'CPS Auto', cpsManual: 'CPS Manual', spacebar: 'SPACEBAR',
      score: 'SCORE', stardustLabel: 'STARDUST', fever: 'FEVER', feverTime: 'FEVER TIME',
      shop: 'Shop', special: 'Special · Custom Items', epics: 'Epic Trophy Shelf', stardustTab: 'Stardust',
      tasks: 'Tasks', themes: 'Themes', stats: 'Stats', data: 'Data', leaderboard: 'Leaderboard',
      giftTree: 'Gift Tree', changelog: 'Changelog', signIn: 'Sign in', signUp: 'Sign up', signOut: 'Sign out', admin: 'Admin Panel',
      email: 'Email', password: 'Password', displayName: 'Display name',
      pwPlaceholder: 'Password (8+ chars, lowercase + number + special)',
      lang: 'Language', langEn: 'English', langKo: '한국어',
      pwPolicyHint: 'Password: 8–4096 characters with a lowercase letter, a number, and a special character.',
      pwRuleLen: '8–4096 characters', pwRuleLower: 'Lowercase letter (a–z)', pwRuleNum: 'Number (0–9)', pwRuleSpecial: 'Special character (! @ # $ % …)',
      pwWeakMsg: 'Password must be 8–4096 characters and include a lowercase letter, a number, and a special character (e.g. pass123!).',
      buy: 'Buy', max: 'MAX', owned: 'Owned', locked: 'Locked', equipped: 'Equipped', equip: 'Equip',
      claim: 'Claim', claimed: 'Claimed', claimAll: 'Claim All', close: 'Close', save: 'Save', cancel: 'Cancel', ok: 'OK',
      homeUniverse: 'Home Universe', stardustUniverse: 'Stardust Universe', lifetime: 'Lifetime', playtime: 'Playtime',
      streak: 'Streak', topup: 'Watch ad', level: 'Lv', ascendas: 'Ascend', prestige: 'Prestige',
      periodicSync: 'RTDB sync', saveInterval: 'Save interval', syncNow: 'Sync now',
      noticeLogin: 'Sign in to sync your score, leaderboard and special items.',
      pendingMsg: 'Your account is waiting for admin approval.', rejectedMsg: 'Your account was rejected by an admin.',
      bannedMsg: 'Your account is banned.', maintenanceMsg: 'Maintenance in progress — the game is read-only for now.',
      notSynced: 'Not synced yet', affordableOnly: 'Affordable only', hideMax: 'Hide maxed',
      shopEmpty: 'Nothing here. Try a different filter.',
      specialNote: 'A separate space for items created by the Head-Admin in the admin panel. FOR SALE items can be bought here; ASSIGNED items are already in your collection. Draft items never appear here.',
      adminMade: 'ADMIN-MADE', customEmpty: 'No special items yet. The Head-Admin can create them in 🛡️ Admin Panel → 특별 아이템.',
      stardustNote: 'Stardust is a second currency. Generators collect it in both universes. Resonance boosts Home CPS (max 20, ×3). Hyperdrive boosts generators (max 10, ×2).',
      generators: 'Generators',
      prestigeResetNote: 'Prestige Reset — reset Home progress for a permanent +25% bonus per prestige level. Keeps Epics, Themes, Achievements, Stardust upgrades and Admin-assigned custom items.',
      prestigePreview: 'Prestige Preview', playOffline: '▶ Play offline (not synced)', checkAgain: 'Check again',
      statusWaiting: 'Waiting for approval', statusBanned: 'Banned', statusRejected: 'Rejected',
      authSwitchSignIn: 'New here?', authSwitchSignUp: 'Already have an account?', btnToggleSignUp: 'Create an account', btnToggleSignIn: 'Sign in instead',
      rarityCommon: 'common', rarityRare: 'rare', rarityEpic: 'epic', rarityLegendary: 'legendary', rarityMythic: 'mythic',
      tabRegular: 'Regular', tabLimited: 'Limited', tabRepeatable: 'Repeatable',
      tabOwned: 'Owned', tabShop: 'Purchasable', tabTask: 'Task Rewards', tabAdmin: 'Admin',
      themesNote: '✶ CPS bonuses are active only while the theme is equipped.',
      noThemes: 'No themes here yet.', noTasks: 'No tasks in this tab yet.',
      viewTasks: 'View Tasks', adminOnly: 'Admin only', equippedPill: '✓ Equipped',
      epicsIntro: 'Epic Trophy Shelf — one-time milestone purchases. Each is permanent (kept through Prestige) and multiplies ALL CPS forever.',
      boardIntro: 'Public leaderboard (hidden / DQ / flagged entries are excluded). Updated on every RTDB sync.',
      boardEmpty: 'No scores yet — be the first!',
      giftsIntro: 'Gift Tree — holds up to {cap} gifts. Open one for +value% of your current score.',
      giftsEmpty: 'No gifts yet. Friends and the admin can send you one.',
      statSessionScore: 'Session Score', statLifetimeScore: 'Lifetime Score', statScoreCurrent: 'Score (current)',
      statSessionClicks: 'Session Clicks', statLifetimeClicks: 'Lifetime Clicks', statPeakManualCps: 'Peak Manual CPS',
      statBest10sBurst: 'Best 10s Burst CPS', statAvgCpsSession: 'Average CPS (session)', statPlaytime: 'Playtime', statPrestiges: 'Prestiges',
      statsTrend: 'Lifetime score trend', statsSpeedrunTitle: 'Speedrun Goals', statsSpeedrunSub: '— PB splits (playtime at first reach)',
      thScore: 'Score', thPbSplit: 'PB split', thLive: 'Live', oneHourTarget: '1h target',
      achievementsTitle: 'Achievements', thWhen: 'When', thCps: 'CPS', thMode: 'Mode',
      noRuns: 'No runs logged yet (logged every 5 min and on Prestige).',
      statsBenchmarkTitle: 'Global benchmark', thMilestone: 'Milestone', thYourPosition: 'Your position', reached: '✅ reached',
      tierBeginner: 'Beginner', tierInvestor: 'Investor', tierTycoon: 'Tycoon', tierMogul: 'Mogul', tierMagnate: 'Magnate',
      tierCosmic: 'Cosmic player', tierStardust: 'Stardust pioneer', tierDeepsea: 'Deep-sea legend',
      shareCardTitle: 'Shareable summary card', copySummary: 'Copy summary',
      dataSyncTitle: 'Periodic RTDB activity sync', dataExportTitle: 'Export', dataImportTitle: 'Import',
      copyExport: 'Copy export', downloadJson: 'Download .json', validateImport: 'Validate & Import', rollbackBackupBtn: '↩ Rollback 1-slot backup',
      importAdminOnly: 'Data import is Admin-only. Ask an admin to restore your backup.',
      dataResetTitle: 'Reset Code Protection', dataSettingsTitle: 'Settings',
      lowPowerSetting: 'Low-power / Chromebook', notationSetting: 'Notation', soundSetting: 'Sound',
      notationShort: 'Short (1.23M)', notationSci: 'Scientific (1.23e6)', notationFull: 'Full (1,234,567)',
      keybindSetting: 'Trigger key', effectsSetting: 'Effects', particlesLabel: 'particles', hapticsLabel: 'haptics',
      dataChangelogTitle: 'Changelog', openChangelog: 'Open changelog (v1.0.0)', openBtn: 'Open',
      taskLimitedPill: '⏳ limited', taskTournamentPill: '🏆 tournament', rewardLabel: 'Reward',
      goalTotalClicks: 'Total clicks', goalLifetime: 'Lifetime score', goalOwnedCount: 'Items owned', goalEpics: 'Epics owned',
      goalStardustUnlocked: 'Stardust universe', goalLifetimeStardust: 'Lifetime Stardust', goalPrestiges: 'Prestiges',
      goalStreak: 'Daily streak', goalThemeCount: 'Themes owned', goalSessionClicks: 'Session clicks', goalBest10sBurst: 'Best 10s burst CPS',
      adminTasks: 'Admin Tasks', targetLabel: 'target'
    },
    ko: {
      title: '스페이스바 클리커', tagline: '스페이스바를 눌러 점수를 쌓으세요! 1시간 안에 1억 점수에 도전!',
      cpsAuto: '자동 CPS', cpsManual: '수동 CPS', spacebar: '스페이스바',
      score: '점수', stardustLabel: '스타더스트', fever: '피버', feverTime: '피버 타임',
      shop: '상점', special: '관리자 특별 아이템', epics: '에픽 트로피 진열대', stardustTab: '스타더스트',
      tasks: '과제', themes: '테마', stats: '통계', data: '데이터', leaderboard: '순위표',
      giftTree: '선물 나무', changelog: '변경 로그', signIn: '로그인', signUp: '회원가입', signOut: '로그아웃', admin: '관리자 패널',
      email: '이메일', password: '비밀번호', displayName: '표시 이름',
      pwPlaceholder: '비밀번호 (8자 이상, 소문자+숫자+특수문자)',
      lang: '언어', langEn: 'English', langKo: '한국어',
      pwPolicyHint: '비밀번호: 8~4096자이며 영문 소문자·숫자·특수문자를 모두 포함해야 합니다.',
      pwRuleLen: '8~4096자', pwRuleLower: '영문 소문자 포함 (a–z)', pwRuleNum: '숫자 포함 (0–9)', pwRuleSpecial: '특수문자 포함 (! @ # $ % …)',
      pwWeakMsg: '비밀번호는 8~4096자이고 영문 소문자·숫자·특수문자를 모두 포함해야 합니다. (예: pass123!)',
      buy: '구매', max: '최대', owned: '보유', locked: '잠김', equipped: '장착 중', equip: '장착',
      claim: '받기', claimed: '받음', claimAll: '모두 받기', close: '닫기', save: '저장', cancel: '취소', ok: '확인',
      homeUniverse: '홈 유니버스', stardustUniverse: '스타더스트 유니버스', lifetime: '누적', playtime: '플레이 시간',
      streak: '연속 접속', topup: '광고 시청', level: '레벨', ascendas: '승천', prestige: '환생',
      periodicSync: 'RTDB 동기화', saveInterval: '저장 주기', syncNow: '지금 동기화',
      noticeLogin: '로그인하면 점수·순위표·특별 아이템이 동기화됩니다.',
      pendingMsg: '관리자 승인을 기다리는 중입니다.', rejectedMsg: '관리자가 계정을 거절했습니다.',
      bannedMsg: '차단된 계정입니다.', maintenanceMsg: '점검 중입니다 — 지금은 읽기 전용입니다.',
      notSynced: '아직 동기화되지 않음', affordableOnly: '살 수 있는 것만', hideMax: '최대 보유 숨기기',
      shopEmpty: '표시할 항목이 없습니다. 다른 필터를 시도해 보세요.',
      specialNote: '관리자 패널에서 총괄 관리자가 만든 아이템 전용 공간입니다. 판매 중 아이템은 여기서 구매할 수 있고, 할당됨 아이템은 이미 내 컬렉션에 들어 있습니다. 초안 아이템은 절대 표시되지 않습니다.',
      adminMade: '관리자 제작', customEmpty: '아직 특별 아이템이 없습니다. 총괄 관리자가 🛡️ 관리자 패널 → 특별 아이템에서 만들 수 있습니다.',
      stardustNote: '스타더스트는 두 번째 재화입니다. 생성기는 두 유니버스 모두에서 모입니다. 공명은 홈 CPS를 (최대 20레벨, ×3), 하이퍼드라이브는 생성기를 (최대 10레벨, ×2) 강화합니다.',
      generators: '생성기',
      prestigeResetNote: '환생 리셋 — 환생 레벨당 영구 +25% 보너스를 얻고 홈 진행도를 초기화합니다. 에픽, 테마, 업적, 스타더스트 업그레이드, 관리자 할당 커스텀 아이템은 유지됩니다.',
      prestigePreview: '환생 미리보기', playOffline: '▶ 오프라인 플레이 (동기화 안 됨)', checkAgain: '다시 확인',
      statusWaiting: '승인 대기 중', statusBanned: '차단됨', statusRejected: '거절됨',
      authSwitchSignIn: '처음이신가요?', authSwitchSignUp: '이미 계정이 있나요?', btnToggleSignUp: '회원가입', btnToggleSignIn: '로그인',
      rarityCommon: '일반', rarityRare: '레어', rarityEpic: '에픽', rarityLegendary: '전설', rarityMythic: '신화',
      tabRegular: '일반', tabLimited: '기간 한정', tabRepeatable: '반복',
      tabOwned: '보유', tabShop: '구매 가능', tabTask: '과제 보상', tabAdmin: '관리자',
      themesNote: '✶ CPS 보너스는 테마를 장착하는 동안에만 적용됩니다.',
      noThemes: '아직 테마가 없습니다.', noTasks: '이 탭에는 아직 과제가 없습니다.',
      viewTasks: '과제 보기', adminOnly: '관리자 전용', equippedPill: '✓ 장착 중',
      epicsIntro: '에픽 트로피 진열대 — 1회성 기념 구매. 영구 적용(환생 유지)되며 모든 CPS에 영원히 곱해집니다.',
      boardIntro: '공개 순위표 (숨김 / 실격 / 신고된 항목은 제외). RTDB 동기화마다 갱신됩니다.',
      boardEmpty: '아직 점수가 없습니다 — 첫 번째가 되어 보세요!',
      giftsIntro: '선물 나무 — 최대 {cap}개의 선물을 보관합니다. 하나를 열면 현재 점수의 +값%를 받습니다.',
      giftsEmpty: '아직 선물이 없습니다. 친구나 관리자가 보낼 수 있습니다.',
      statSessionScore: '세션 점수', statLifetimeScore: '누적 점수', statScoreCurrent: '현재 점수',
      statSessionClicks: '세션 클릭', statLifetimeClicks: '누적 클릭', statPeakManualCps: '최고 수동 CPS',
      statBest10sBurst: '최고 10초 버스트 CPS', statAvgCpsSession: '평균 CPS (세션)', statPlaytime: '플레이 시간', statPrestiges: '환생',
      statsTrend: '누적 점수 추이', statsSpeedrunTitle: '스피드런 목표', statsSpeedrunSub: '— PB 스플릿 (처음 도달한 플레이 시간)',
      thScore: '점수', thPbSplit: 'PB 스플릿', thLive: '현재', oneHourTarget: '1시간 목표',
      achievementsTitle: '업적', thWhen: '시각', thCps: 'CPS', thMode: '모드',
      noRuns: '아직 기록된 런이 없습니다 (5분마다 및 환생 시 기록).',
      statsBenchmarkTitle: '글로벌 벤치마크', thMilestone: '마일스톤', thYourPosition: '내 위치', reached: '✅ 달성',
      tierBeginner: '입문자', tierInvestor: '투자자', tierTycoon: '대부호', tierMogul: '거물', tierMagnate: '재벌',
      tierCosmic: '우주 플레이어', tierStardust: '스타더스트 개척자', tierDeepsea: '심해 전설',
      shareCardTitle: '공유용 요약 카드', copySummary: '요약 복사',
      dataSyncTitle: '주기적 RTDB 활동 동기화', dataExportTitle: '내보내기', dataImportTitle: '가져오기',
      copyExport: '내보내기 복사', downloadJson: '.json 다운로드', validateImport: '검증 후 가져오기', rollbackBackupBtn: '↩ 1슬롯 백업으로 되돌리기',
      importAdminOnly: '데이터 가져오기는 관리자만 가능해요. 백업 복구가 필요하면 관리자에게 요청해 주세요.',
      dataResetTitle: '리셋 코드 보호', dataSettingsTitle: '설정',
      lowPowerSetting: '저전력 / 크롬북', notationSetting: '표기법', soundSetting: '사운드',
      notationShort: '축약 (1.23M)', notationSci: '과학 (1.23e6)', notationFull: '전체 (1,234,567)',
      keybindSetting: '트리거 키', effectsSetting: '효과', particlesLabel: '파티클', hapticsLabel: '진동',
      dataChangelogTitle: '변경 로그', openChangelog: '변경 로그 열기 (v1.0.0)', openBtn: '열기',
      taskLimitedPill: '⏳ 기간 한정', taskTournamentPill: '🏆 토너먼트', rewardLabel: '보상',
      goalTotalClicks: '총 클릭', goalLifetime: '누적 점수', goalOwnedCount: '보유 아이템', goalEpics: '보유 에픽',
      goalStardustUnlocked: '스타더스트 유니버스', goalLifetimeStardust: '누적 스타더스트', goalPrestiges: '환생',
      goalStreak: '연속 접속', goalThemeCount: '보유 테마', goalSessionClicks: '세션 클릭', goalBest10sBurst: '최고 10초 버스트 CPS',
      adminTasks: '관리자 과제', targetLabel: '목표'
    }
  };

  global.CATALOG = CATALOG;
  global.CATALOG_MAP = CATALOG_MAP;
  global.ERAS = ERAS;
  global.ERA_MAP = ERA_MAP;
  global.BALANCE_K = BALANCE_K;
  global.EPICS = EPICS;
  global.EPICS_MAP = EPICS_MAP;
  global.STARDUST_UNLOCK = STARDUST_UNLOCK;
  global.STARDUST_GENS = STARDUST_GENS;
  global.STARDUST_UPGRADES = STARDUST_UPGRADES;
  global.THEMES = THEMES;
  global.THEMES_MAP = THEMES_MAP;
  global.TASKS = TASKS;
  global.TASKS_MAP = TASKS_MAP;
  global.ACHIEVEMENTS = ACHIEVEMENTS;
  global.SPEEDRUN_GOALS = SPEEDRUN_GOALS;
  global.SYNERGIES = SYNERGIES;
  global.SKILLS = SKILLS;
  global.SKILL_MAP = (function () { var m = {}; SKILLS.forEach(function (s) { m[s.id] = s; }); return m; })();
  global.MILESTONES = MILESTONES;
  global.MILESTONE_BONUS = MILESTONE_BONUS;
  global.CHALLENGES = CHALLENGES;
  global.CHALLENGE_MAP = (function () { var m = {}; CHALLENGES.forEach(function (c) { m[c.id] = c; }); return m; })();
  global.SOUND_PACKS = SOUND_PACKS;
  global.TIPS = TIPS;
  global.ERA_STAGE_STYLE = ERA_STAGE_STYLE;
  global.CHANGELOG = CHANGELOG;
  global.I18N = I18N;
  global.ClickerCatalog = {
    SC: sc, PRESTIGE_BASE: 1e25, PRESTIGE_GROW: 1000, prestigeReq: prestigeReq,
    resonanceMult: resonanceMult, hyperdriveMult: hyperdriveMult, forgeMult: forgeMult, upgradeCost: upgradeCost,
    skillHasteMult: skillHasteMult, skillDurationMult: skillDurationMult, milestoneMult: milestoneMult, milestoneCount: milestoneCount,
    GEN_MAP: (function () { var m = {}; STARDUST_GENS.forEach(function (g) { m[g.id] = g; }); return m; })(),
    UP_MAP: (function () { var m = {}; STARDUST_UPGRADES.forEach(function (u) { m[u.id] = u; }); return m; })()
  };
})(typeof window !== 'undefined' ? window : globalThis);
