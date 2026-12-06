/* きょうの予定 — 放課後・休日の予定ボード（試作 第1版）
   データはこの端末の中（localStorage）だけに保存する。 */
"use strict";

/* ===== 予定の種類 ===== */
const TYPES = {
  koku:   { label: "国語", cat: "study", c: "#d0574b", bg: "#fbe3e0" },
  suu:    { label: "数学", cat: "study", c: "#3b6fd1", bg: "#dfe9fb" },
  ri:     { label: "理科", cat: "study", c: "#3a9a55", bg: "#dcf1e1" },
  sha:    { label: "社会", cat: "study", c: "#c07a2a", bg: "#f8e8d2" },
  ei:     { label: "英語", cat: "study", c: "#7d55c7", bg: "#ebe2f8" },
  eiapp:  { label: "英単語・リスニング", cat: "study", c: "#b04fb0", bg: "#f6e1f6" },
  jukuhw: { label: "塾の宿題", cat: "study", c: "#2a8f8f", bg: "#d8f0f0" },
  gakuhw: { label: "学校の宿題", cat: "study", c: "#4a5aa8", bg: "#e1e5f5" },
  juku:   { label: "塾", cat: "juku", c: "#1f2937", bg: "#4b5563" },
  moshi:  { label: "模試", cat: "juku", c: "#1f2937", bg: "#4b5563" },
  move:   { label: "移動・準備", cat: "fixed", c: "#b8bec8", bg: "#eef0f3" },
  meal:   { label: "ごはん", cat: "fixed", c: "#d4a900", bg: "#fff4c7" },
  bath:   { label: "お風呂", cat: "fixed", c: "#3aa0c8", bg: "#dcf2fb" },
  brk:    { label: "休憩", cat: "fixed", c: "#9bb59b", bg: "#f1f6f1" },
  tv:     { label: "テレビ", cat: "fun", c: "#c0508a", bg: "#fbe3ef" },
  pc:     { label: "パソコン", cat: "fun", c: "#d0703a", bg: "#fde8dc" },
  cook:   { label: "料理", cat: "fun", c: "#b8860b", bg: "#fff0d6" },
  free:   { label: "自由時間", cat: "fun", c: "#5a9a5a", bg: "#e6f4e6" },
};
const STUDY = ["koku", "suu", "ri", "sha", "ei", "eiapp", "jukuhw", "gakuhw"];
const OTHER = ["juku", "tv", "pc", "cook", "free"];
const STEP = 15;           // 15分きざみ
const UNIT = 30;           // 置くときは30分
const DOW = ["日", "月", "火", "水", "木", "金", "土"];

/* ===== 保存 ===== */
const store = {
  get(k, d) { try { const v = localStorage.getItem("kyou-" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("kyou-" + k, JSON.stringify(v)); } catch (e) { toast("保存できませんでした"); } },
};
const DEFAULT_SETTINGS = {
  studyMin: 120, jukuStudyMin: 60,
  wdStart: "15:00", wdEnd: "22:00",   // 平日（学校の日）の時間帯。年度ごとに確認する
  juku: [],
  dinner: { start: "18:30", dur: 30 },
  lunch: { start: "12:00", dur: 45 },
  bath: { start: "20:30", dur: 30 },
  screenLimit: 60,
};
let S = Object.assign({}, DEFAULT_SETTINGS, store.get("settings", {}));
const firstRun = !store.get("settings", null);

/* ===== 時間の道具 ===== */
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const fmt = (m) => Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0");
const dur = (m) => (m >= 60 ? Math.floor(m / 60) + "時間" : "") + (m % 60 ? (m % 60) + "分" : (m ? "" : "0分"));
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
let uid = Date.now();
const newId = () => "b" + (uid++).toString(36);

/* ===== 1日のデータ ===== */
function isOff(date, rec) {
  if (rec && typeof rec.holiday === "boolean") return rec.holiday;
  return date.getDay() === 0 || date.getDay() === 6;
}
function range(date, rec) { return isOff(date, rec) ? [9 * 60, 22 * 60] : [toMin(S.wdStart), toMin(S.wdEnd)]; }
const MAX_JUKU = 5;
const fiscalYear = (d) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1); // 4月はじまり

function loadDay(date) {
  const key = "day-" + ymd(date);
  let rec = store.get(key, null);
  if (!rec) { rec = { blocks: [] }; makeAuto(date, rec); store.set(key, rec); }
  else if (ymd(date) >= ymd(today0()) && !(Array.isArray(rec.seeded) && SEEDS.every((t) => rec.seeded.includes(t)))) {
    makeAuto(date, rec); store.set(key, rec); // 自動で入れる種類が増えたとき
  }
  return rec;
}
function saveDay() { store.set("day-" + ymd(cur), day); }

function overlaps(blocks, s, d, skipId) {
  return blocks.some((b) => b.id !== skipId && s < b.s + b.d && b.s < s + d);
}
function fits(s, d, skipId) {
  const [a, z] = range(cur, day);
  return s >= a && s + d <= z && !overlaps(day.blocks, s, d, skipId);
}

/* 設定から「自動で入る予定」（塾・移動・ごはん・お風呂）を作る。
   すでにある自分の予定は残し、塾とぶつかるものだけ外す。 */
function makeAuto(date, rec) {
  const [a, z] = range(date, rec);
  const inRange = (b) => b.s >= a && b.s + b.d <= z;
  const lostSeeds = rec.blocks.filter((b) => b.seed && !inRange(b)).map((b) => b.seed);
  let removed = rec.blocks.filter((b) => !b.auto && !b.seed && !inRange(b)).length; // 時間帯の外になった予定
  const keep = rec.blocks.filter((b) => !b.auto && inRange(b));
  const out = [];
  // 塾（最優先）と前後30分の移動
  // 塾の時間は週のはじめに確かめた内容（その週だけの変更・休み）を使う。なければ設定どおり
  const wk = store.get("wk-" + ymd(mondayOf(date)), null);
  const base = wk && Array.isArray(wk.juku) ? wk.juku.filter((j) => !j.off) : S.juku;
  const jk = base.filter((j) => Number(j.dow) === date.getDay()).map((j) => ({ ...j, t: "juku" }));
  // その週だけの予定：土曜の塾・日曜の模試
  if (wk && wk.satJuku && date.getDay() === 6) jk.push({ ...SAT_JUKU, t: "juku", name: "塾（土曜）" });
  if (wk && wk.sunMoshi && date.getDay() === 0) jk.push({ ...SUN_MOSHI, t: "moshi" });
  for (const j of jk) {
    let s = Math.max(a, toMin(j.start)), e = Math.min(z, toMin(j.end));
    if (e <= s) continue;
    out.push({ id: newId(), t: j.t, s, d: e - s, auto: true, name: j.name });
    const b0 = Math.max(a, s - 30); if (b0 < s) out.push({ id: newId(), t: "move", s: b0, d: s - b0, auto: true });
    const e1 = Math.min(z, e + 30); if (e1 > e) out.push({ id: newId(), t: "move", s: e, d: e1 - e, auto: true });
  }
  // 塾・移動とぶつかる自分の予定は外す
  const kept = keep.filter((b) => { const hit = out.some((o) => b.s < o.s + o.d && o.s < b.s + b.d); if (hit) { if (b.seed) lostSeeds.push(b.seed); else removed++; } return !hit; });
  rec.blocks = kept.concat(out);
  // ごはん・お風呂：決めた時間に入れる。ふさがっていたら、あとの空いている時間へ
  const fixed = [];
  if (isOff(date, rec)) fixed.push({ t: "meal", name: "昼ごはん", ...S.lunch });
  fixed.push({ t: "meal", name: "夜ごはん", ...S.dinner });
  fixed.push({ t: "bath", ...S.bath });
  for (const f of fixed) {
    const d = Number(f.dur);
    for (let s = Math.max(a, toMin(f.start)); s + d <= z; s += STEP) {
      if (!overlaps(rec.blocks, s, d)) { rec.blocks.push({ id: newId(), t: f.t, s, d, auto: true, name: f.name }); break; }
    }
  }
  // 数学と英語は毎日1コマずつ、空いているところへ自動で入れる（はじめての日と、外れたとき）
  // seeded：もう入れたことのある種類（あとから増えた種類は、作ってある日にも入れる）
  const done_ = rec.seeded === true ? ["suu", "ei"] : (rec.seeded || []);
  const seeds = SEEDS.filter((t) => !done_.includes(t)).concat(lostSeeds);
  for (const t of seeds) placeFirstFree(rec, t, a, z);
  rec.seeded = SEEDS.slice();
  return removed;
}

const SEEDS = ["suu", "ei", "eiapp"];
const SAT_JUKU = { start: "17:30", end: "18:50" };   // 土曜の塾（不定期・時間は固定）
const SUN_MOSHI = { start: "09:40", end: "12:20" };  // 日曜の模試
function chainIn(blocks, s, dir) {
  let total = 0, t = s;
  for (;;) {
    const b = blocks.find((x) => TYPES[x.t].cat === "study" && (dir < 0 ? x.s + x.d === t : x.s === t));
    if (!b) return total; total += b.d; t = dir < 0 ? b.s : b.s + b.d;
  }
}
function placeFirstFree(rec, t, a, z) {
  for (let s = a; s + UNIT <= z; s += STEP) {
    if (overlaps(rec.blocks, s, UNIT)) continue;
    if (chainIn(rec.blocks, s, -1) + UNIT + chainIn(rec.blocks, s + UNIT, 1) > 60) continue;
    rec.blocks.push({ id: newId(), t, s, d: UNIT, seed: t });
    return true;
  }
  return false;
}

/* ===== 勉強の集計 ===== */
const isStudy = (b) => TYPES[b.t].cat === "study";
const hasJuku = (rec) => rec.blocks.some((b) => TYPES[b.t].cat === "juku");
const targetOf = (rec) => (hasJuku(rec) ? S.jukuStudyMin : S.studyMin);
function dayStats(rec) {
  let plan = 0, done = 0;
  for (const b of rec.blocks) if (isStudy(b)) { plan += b.d; if (b.done) done += b.d; }
  return { plan, done, target: targetOf(rec) };
}
/* 今週（月〜日）に置いたコマを科目ごとに数える。まだ開いていない日もここで作る */
function weekStats() {
  let target = 0, plan = 0, done = 0;
  const by = {}; STUDY.forEach((t) => (by[t] = { plan: 0, done: 0 }));
  const mon = mondayOf(cur);
  for (let i = 0; i < 7; i++) {
    const dt = addDays(mon, i);
    const rec = ymd(dt) === ymd(cur) ? day : loadDay(dt);
    target += targetOf(rec);
    for (const b of rec.blocks) if (isStudy(b)) {
      plan += b.d; by[b.t].plan += b.d;
      if (b.done) { done += b.d; by[b.t].done += b.d; }
    }
  }
  return { target, plan, done, left: Math.max(0, plan - done), by, mon };
}

/* ===== 画面 ===== */
const $ = (id) => document.getElementById(id);
let cur = today0();
let day = loadDay(cur);
let picked = null;    // パレットでタップして選んだ種類
let moving = null;    // 「うごかす」中のブロック
const ROW = 22;

function render() {
  renderTop();
  renderTimeline();
  renderPalette();
  renderHint();
}

function renderTop() {
  const isToday = ymd(cur) === ymd(today0());
  $("dateBtn").innerHTML = `${cur.getMonth() + 1}月${cur.getDate()}日（${DOW[cur.getDay()]}）<small>${isToday ? "きょう" : "きょうへ"}</small>`;
  const st = dayStats(day), wk = weekStats();
  const pct = (v, t) => Math.min(100, t ? (v / t) * 100 : 0);
  $("summary").innerHTML = `
    <div class="sumbox"><div class="lbl">きょうの勉強（目標 ${dur(st.target)}）</div>
      <div class="val">${dur(st.plan)}<small> 予定 ／ できた ${dur(st.done)}</small></div>
      <div class="bar"><i class="plan" style="width:${pct(st.plan, st.target)}%"></i><i class="done" style="width:${pct(st.done, st.target)}%"></i></div></div>
    <button class="sumbox weekbox" type="button" id="weekBtn"><div class="lbl">今週の勉強 のこり ▸</div>
      <div class="val">${dur(wk.left)}<small> ／ 予定 ${dur(wk.plan)}</small></div>
      <div class="bar"><i class="left" style="width:${pct(wk.left, wk.plan)}%"></i></div></button>`;
  $("weekBtn").onclick = openWeek;
  const off = isOff(cur, day);
  const flag = document.createElement("div");
  flag.className = "dayflag";
  flag.innerHTML = `<button class="chipbtn ${off ? "on" : ""}" type="button" id="offBtn">${off ? "休みの日（9:00〜22:00）" : `学校の日（${S.wdStart.replace(/^0/, "")}〜${S.wdEnd.replace(/^0/, "")}）`}</button><span>タップで切りかえ</span>`;
  document.querySelectorAll(".dayflag").forEach((el) => el.remove());
  $("summary").after(flag);
  $("offBtn").onclick = () => {
    day.holiday = !isOff(cur, day);
    const n = makeAuto(cur, day); saveDay(); render();
    toast(day.holiday ? "休みの日にしました" : "学校の日にしました" + (n ? `（${n}件外しました）` : ""));
  };
}

function renderTimeline() {
  const [a, z] = range(cur, day);
  const rows = (z - a) / STEP;
  const tl = $("timeline");
  tl.innerHTML = "";
  const labels = document.createElement("div");
  labels.className = "tlabels";
  labels.style.height = rows * ROW + "px";
  for (let m = a; m <= z; m += 60) {
    const d = document.createElement("div");
    d.style.top = ((m - a) / STEP) * ROW + 1 + "px";
    d.textContent = fmt(m);
    labels.appendChild(d);
  }
  const grid = document.createElement("div");
  grid.className = "grid" + (picked || moving ? " picking" : "");
  grid.id = "grid";
  for (let i = 0; i < rows; i++) {
    const sl = document.createElement("div");
    sl.className = "slot" + ((a + i * STEP) % 60 === 0 ? " hour" : "");
    sl.dataset.m = a + i * STEP;
    grid.appendChild(sl);
  }
  for (const b of day.blocks.slice().sort((x, y) => x.s - y.s)) grid.appendChild(blockEl(b, a));
  // いまの時刻
  if (ymd(cur) === ymd(today0())) {
    const n = new Date(), nm = n.getHours() * 60 + n.getMinutes();
    if (nm >= a && nm <= z) {
      const line = document.createElement("div");
      line.className = "now"; line.id = "nowLine";
      line.style.top = ((nm - a) / STEP) * ROW + "px";
      grid.appendChild(line);
    }
  }
  grid.addEventListener("click", onGridClick);
  tl.append(labels, grid);
}

function blockEl(b, a) {
  const T = TYPES[b.t];
  const el = document.createElement("button");
  el.type = "button";
  el.className = "blk " + b.t + (b.d < 30 ? " small" : "") + (b.done ? " done" : "") + (moving && moving.id === b.id ? " moving" : "");
  el.style.setProperty("--c", T.c);
  el.style.setProperty("--bg2", T.bg);
  el.style.top = ((b.s - a) / STEP) * ROW + 1 + "px";
  el.style.height = (b.d / STEP) * ROW - 2 + "px";
  el.dataset.id = b.id;
  const name = b.name || T.label;
  el.innerHTML = `<span class="nm">${name}</span><span class="tm">${fmt(b.s)}〜${fmt(b.s + b.d)}</span>` + (b.done ? stampSvg(true) : "");
  return el;
}

function stampSvg(small) {
  return `<svg class="${small ? "stampmark" : ""}" viewBox="0 0 100 100" aria-label="できた">
    <circle cx="50" cy="50" r="44" fill="none" stroke="#e5484d" stroke-width="${small ? 7 : 6}"/>
    <circle cx="50" cy="50" r="35" fill="none" stroke="#e5484d" stroke-width="${small ? 0 : 2}"/>
    ${small ? `<path d="M28 52 L44 67 L73 35" fill="none" stroke="#e5484d" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<text x="50" y="60" text-anchor="middle" font-size="26" font-weight="700" fill="#e5484d" font-family="BIZ UDPGothic, sans-serif">できた</text>`}
  </svg>`;
}

function renderPalette() {
  const p = $("palette");
  const chip = (t) => `<button class="chip ${picked === t ? "sel" : ""}" type="button" data-t="${t}" style="--c:${TYPES[t].c};--bg2:${t === "juku" ? "#e5e7eb" : TYPES[t].bg}">${TYPES[t].label}</button>`;
  p.innerHTML = `<div class="palrow"><span class="glbl">勉強</span>${STUDY.map(chip).join("")}</div>
    <div class="palrow"><span class="glbl">ほか</span>${OTHER.map(chip).join("")}</div>`;
  p.querySelectorAll(".chip").forEach(setupChip);
}

function renderHint() {
  const h = $("hint");
  if (picked) { h.innerHTML = `<span>「${TYPES[picked].label}」を置く時間をタップ</span><button type="button" id="hintX">やめる</button>`; h.hidden = false; }
  else if (moving) { h.innerHTML = `<span>「${moving.name || TYPES[moving.t].label}」をうごかす先をタップ</span><button type="button" id="hintX">やめる</button>`; h.hidden = false; }
  else { h.hidden = true; return; }
  $("hintX").onclick = () => { picked = null; moving = null; render(); };
}

/* ===== 置く ===== */
function minuteAt(clientY, grabOffsetRows) {
  const g = $("grid"); if (!g) return null;
  const r = g.getBoundingClientRect();
  const [a, z] = range(cur, day);
  const y = clientY - r.top - (grabOffsetRows || 0) * ROW;
  let m = a + Math.round(y / ROW) * STEP;
  return Math.max(a, Math.min(z - STEP, m));
}

function chainBefore(s) {
  let total = 0, t = s;
  for (;;) { const b = day.blocks.find((x) => isStudy(x) && x.s + x.d === t); if (!b) return total; total += b.d; t = b.s; }
}
function chainAfter(e) {
  let total = 0, t = e;
  for (;;) { const b = day.blocks.find((x) => isStudy(x) && x.s === t); if (!b) return total; total += b.d; t = b.s + b.d; }
}

/* 勉強は1時間たったら15分休憩。置ける場所を、指定の時間から近い順にさがす */
function planStudy(s0) {
  const [a, z] = range(cur, day);
  const cands = [];
  for (let k = 0; k <= (z - a) / STEP; k++) { cands.push(s0 + k * STEP); if (k) cands.push(s0 - k * STEP); }
  for (const s of cands) {
    if (s < a || s + UNIT > z) continue;
    if (Math.abs(s - s0) > 60) break;
    if (!fits(s, UNIT)) continue;
    const before = chainBefore(s), after = chainAfter(s + UNIT);
    if (before + UNIT + after <= 60) return { s };
    if (after === 0 && fits(s, UNIT + STEP)) return { s: s + STEP, brk: s };
  }
  return null;
}

function fitsAt(t, s) {
  if (t === "juku") return null; // 長さを聞いてから
  const [a, z] = range(cur, day);
  for (const d of [0, STEP, -STEP, 2 * STEP, -2 * STEP]) {
    const x = s + d; if (x >= a && x + UNIT <= z && fits(x, UNIT)) return x;
  }
  return null;
}

function screenUsed(t) {
  return day.blocks.filter((b) => b.t === "tv" || b.t === "pc").reduce((n, b) => n + b.d, 0);
}

function place(t, s) {
  if (t === "juku") { askJuku(s); return; }
  if (TYPES[t].cat === "study") {
    const p = planStudy(s);
    if (!p) { toast("そこには入りません。空いている時間をえらんでね"); return; }
    if (p.brk != null) { day.blocks.push({ id: newId(), t: "brk", s: p.brk, d: STEP }); toast("1時間勉強したので、15分休憩を入れました"); }
    day.blocks.push({ id: newId(), t, s: p.s, d: UNIT });
  } else {
    if ((t === "tv" || t === "pc") && screenUsed(t) + UNIT > S.screenLimit) {
      toast("テレビとパソコンは合わせて1日1時間まで"); return;
    }
    const x = fitsAt(t, s);
    if (x == null) { toast("そこには入りません。空いている時間をえらんでね"); return; }
    day.blocks.push({ id: newId(), t, s: x, d: UNIT });
  }
  sfx("tap");
  saveDay(); render();
}

function askJuku(s) {
  const opts = [60, 90, 120, 150, 180];
  openSheet(`<h2>塾（ふだんとちがう講座）</h2><div class="sub">${fmt(s)}から。前後30分は移動・準備になります</div>
    <div class="btns">${opts.map((d) => `<button class="btn" data-d="${d}" type="button">${dur(d)}</button>`).join("")}
    <button class="btn wide" data-close type="button">やめる</button></div>`, (el) => {
    el.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => {
      const d = Number(b.dataset.d), [a, z] = range(cur, day);
      if (s + d > z) { toast("22時をこえてしまいます"); return; }
      const clash = day.blocks.filter((x) => x.s < s + d && s < x.s + x.d);
      if (clash.length) { toast("その時間にほかの予定があります。先に動かしてね"); return; }
      day.blocks.push({ id: newId(), t: "juku", s, d });
      // 前後30分のうち、空いている分だけ移動・準備にする
      const b0 = Math.max(a, s - 30);
      let st = s; while (st - STEP >= b0 && !overlaps(day.blocks, st - STEP, STEP)) st -= STEP;
      addMove(st, s);
      const e = s + d, e1 = Math.min(z, e + 30);
      let en = e; while (en + STEP <= e1 && !overlaps(day.blocks, en, STEP)) en += STEP;
      addMove(e, en);
      if (st > b0 || en < e1) toast("前後の予定とかさなるので、移動の時間が30分より短くなっています");
      else toast("塾を入れました");
      closeSheet(); saveDay(); render();
    });
  });
}
function addMove(s, e) { if (e > s) day.blocks.push({ id: newId(), t: "move", s, d: e - s }); }

function onGridClick(ev) {
  const blk = ev.target.closest(".blk");
  if (blk && !moving && !picked) { openBlock(day.blocks.find((b) => b.id === blk.dataset.id)); return; }
  const m = minuteAt(ev.clientY, 0.5);
  if (m == null) return;
  if (picked) { const t = picked; picked = null; place(t, m); return; }
  if (moving) { doMove(moving, m); return; }
  if (!blk) toast("下のボタンをタップするか、ここへドラッグしてね");
}

function doMove(b, s) {
  const [a, z] = range(cur, day);
  s = Math.max(a, Math.min(z - b.d, s));
  if (!fits(s, b.d, b.id)) { toast("そこは空いていません"); return; }
  b.s = s; moving = null; saveDay(); render();
}

/* ===== ドラッグ（パレット → タイムライン） ===== */
function setupChip(chip) {
  let st = null, ghost = null, dropEl = null, raf = 0;
  const t = chip.dataset.t;
  chip.addEventListener("pointerdown", (e) => {
    st = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: false };
  });
  chip.addEventListener("pointermove", (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.drag) {
      const go = e.pointerType === "mouse" ? Math.hypot(dx, dy) > 8 : dy < -12 && Math.abs(dy) > Math.abs(dx);
      if (!go) return;
      st.drag = true; picked = null; moving = null; renderHint();
      try { chip.setPointerCapture(e.pointerId); } catch (_) {}
      ghost = document.createElement("div");
      ghost.className = "ghost"; ghost.textContent = TYPES[t].label;
      ghost.style.setProperty("--c", TYPES[t].c); ghost.style.setProperty("--bg2", TYPES[t].bg);
      document.body.appendChild(ghost);
      dropEl = document.createElement("div"); dropEl.className = "drop";
      $("grid").appendChild(dropEl);
    }
    e.preventDefault();
    ghost.style.left = e.clientX + "px"; ghost.style.top = e.clientY + "px";
    const m = minuteAt(e.clientY, 1);
    const [a] = range(cur, day);
    const ok = t === "juku" ? true : (TYPES[t].cat === "study" ? !!planStudy(m) : fitsAt(t, m) != null);
    dropEl.className = "drop" + (ok ? "" : " bad");
    dropEl.style.top = ((m - a) / STEP) * ROW + "px";
    dropEl.style.height = (t === "juku" ? 4 : 2) * ROW + "px";
    st.m = m;
    // 画面のはしでは自動でスクロール
    cancelAnimationFrame(raf);
    const edge = () => {
      const top = $("top").getBoundingClientRect().bottom, bot = $("palette").getBoundingClientRect().top;
      let v = 0; if (e.clientY < top + 50) v = -8; else if (e.clientY > bot - 50) v = 8;
      if (v) { window.scrollBy(0, v); raf = requestAnimationFrame(edge); }
    };
    edge();
  });
  const end = (e, cancel) => {
    if (!st || e.pointerId !== st.id) return;
    cancelAnimationFrame(raf);
    const s = st; st = null;
    if (ghost) { ghost.remove(); ghost = null; }
    if (dropEl) { dropEl.remove(); dropEl = null; }
    if (s.drag) {
      const pal = $("palette").getBoundingClientRect();
      if (!cancel && e.clientY < pal.top && s.m != null) place(t, s.m);
    } else if (!cancel) {
      picked = picked === t ? null : t; moving = null; render();
    }
  };
  chip.addEventListener("pointerup", (e) => end(e, false));
  chip.addEventListener("pointercancel", (e) => end(e, true));
}

/* ===== ブロックをタップしたとき ===== */
function openBlock(b) {
  if (!b) return;
  const T = TYPES[b.t], name = b.name || T.label;
  const range_ = `${fmt(b.s)}〜${fmt(b.s + b.d)}（${dur(b.d)}）`;
  let html = `<h2>${name}</h2><div class="sub">${range_}</div><div class="btns">`;
  if (T.cat === "study" || T.cat === "fun") {
    html += b.done ? `<button class="btn wide" data-a="undone" type="button">スタンプをとりけす</button>`
      : `<button class="btn done wide" data-a="done" type="button">できた！</button>`;
  }
  if (T.cat === "study") html += `<button class="btn wide" data-a="swap" type="button">科目をかえる</button>`;
  if (T.cat === "fun") html += `<button class="btn" data-a="plus" type="button">＋30分</button><button class="btn" data-a="minus" type="button">−30分</button>`;
  if (b.t === "meal" || b.t === "bath" || b.t === "brk" || b.t === "move") html += `<button class="btn" data-a="up" type="button">▲ 15分はやく</button><button class="btn" data-a="down" type="button">▼ 15分おそく</button>`;
  if (T.cat !== "juku") html += `<button class="btn" data-a="move" type="button">うごかす</button>`;
  html += `<button class="btn danger" data-a="del" type="button">けす</button>`;
  html += `<button class="btn wide" data-close type="button">とじる</button></div>`;
  openSheet(html, (el) => {
    el.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => act(b, x.dataset.a));
  });
}

function act(b, a) {
  if (a === "done") { b.done = true; closeSheet(); saveDay(); render(); showStamp(); return; }
  if (a === "undone") { b.done = false; }
  else if (a === "swap") { swapSheet(b); return; }
  else if (a === "plus") {
    if ((b.t === "tv" || b.t === "pc") && screenUsed(b.t) + UNIT > S.screenLimit) { toast("1日1時間までです"); return; }
    if (!fits(b.s, b.d + UNIT, b.id)) { toast("あとの時間が空いていません"); return; }
    b.d += UNIT;
  } else if (a === "minus") { if (b.d <= UNIT) { toast("これ以上みじかくできません"); return; } b.d -= UNIT; }
  else if (a === "up" || a === "down") {
    const s = b.s + (a === "up" ? -STEP : STEP);
    if (!fits(s, b.d, b.id)) { toast("そこは空いていません"); return; }
    b.s = s; saveDay(); render(); openBlock(b); return;
  } else if (a === "move") { moving = b; picked = null; closeSheet(); render(); return; }
  else if (a === "del") {
    day.blocks = day.blocks.filter((x) => x.id !== b.id);
    if (TYPES[b.t].cat === "juku") day.blocks = day.blocks.filter((x) => !(x.t === "move" && (x.s + x.d === b.s || x.s === b.s + b.d)));
  }
  closeSheet(); saveDay(); render();
}

function openWeek() {
  const wk = weekStats(), end = addDays(wk.mon, 6);
  const max = Math.max(60, ...STUDY.map((t) => wk.by[t].plan));
  const rows = STUDY.map((t) => {
    const r = wk.by[t], T = TYPES[t];
    return `<tr><th><span class="dot" style="background:${T.c}"></span>${T.label}</th>
      <td class="wbar"><div class="bar big">${r.plan ? `<i class="plan" style="width:${(r.plan / max) * 100}%;background:${T.bg};border:1px solid ${T.c}"></i>` : ""}${r.done ? `<i class="done" style="width:${(r.done / max) * 100}%;background:${T.c}"></i>` : ""}</div></td>
      <td class="num">${r.plan ? dur(r.plan) : "−"}</td><td class="num">${r.done ? dur(r.done) : "−"}</td></tr>`;
  }).join("");
  openSheet(`<h2>今週の勉強</h2><div class="sub">${wk.mon.getMonth() + 1}/${wk.mon.getDate()}（月）〜${end.getMonth() + 1}/${end.getDate()}（日）　置いたコマの合計</div>
    <table class="wtable"><thead><tr><th>科目</th><th></th><th class="num">予定</th><th class="num">できた</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th>合計</th><td></td><td class="num">${dur(wk.plan)}</td><td class="num">${dur(wk.done)}</td></tr></tfoot></table>
    <p class="note">1日の勉強時間の目安を合わせると ${dur(wk.target)}（予定との差 ${wk.plan >= wk.target ? "なし" : dur(wk.target - wk.plan) + " たりない"}）</p>
    <div class="btns"><button class="btn wide" type="button" id="wkAsk">土曜の塾・日曜の模試を変える</button><button class="btn wide" data-close type="button">とじる</button></div>`, (el) => {
    el.querySelector("#wkAsk").onclick = () => askWeek(wk.mon);
  });
}

/* 週のはじめに聞く：土曜の塾・日曜の模試 */
function maybeAskWeek() {
  const mon = mondayOf(today0());
  if (!store.get("wk-" + ymd(mon), null)) askWeek(mon);
}
function askWeek(mon) {
  const key = "wk-" + ymd(mon);
  const prev = store.get(key, null) || {};
  const ans = { satJuku: !!prev.satJuku, sunMoshi: !!prev.sunMoshi };
  const order = (d) => (Number(d) + 6) % 7; // 月曜から
  const jk = (Array.isArray(prev.juku) ? prev.juku : S.juku.map((j) => ({ ...j, off: false })))
    .map((j) => ({ ...j })).sort((x, y) => order(x.dow) - order(y.dow) || toMin(x.start) - toMin(y.start));
  const sat = addDays(mon, 5), sun = addDays(mon, 6);
  const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const jrows = jk.length ? jk.map((j, i) => {
    const dt = addDays(mon, order(j.dow));
    return `<div class="jrow wk" data-i="${i}"><span class="jd">${DOW[j.dow]}（${md(dt)}）</span>
      <input type="time" step="300" data-w="start" value="${j.start}"> 〜 <input type="time" step="300" data-w="end" value="${j.end}">
      <button class="btn yn off" type="button" data-off="${i}">休み</button></div>`;
  }).join("") : `<p class="note">登録している塾はありません（設定で入れられます）</p>`;
  const q = (k, title, time) => `<div class="sec"><h3>${title}</h3><p class="note">${time}　前後30分は移動・準備</p>
    <div class="btns"><button class="btn yn" type="button" data-k="${k}" data-v="1">ある</button><button class="btn yn" type="button" data-k="${k}" data-v="0">ない</button></div></div>`;
  openSheet(`<h2>今週の予定をつくる</h2><div class="sub">${md(mon)}（月）〜${md(sun)}（日）</div>
    <div class="sec"><h3>今週の塾の時間</h3><p class="note">ちがう日は時間を直してね。お休みなら「休み」をタップ</p>${jrows}</div>
    ${q("satJuku", `土曜（${md(sat)}）の塾はある？`, "17:30〜18:50")}
    ${q("sunMoshi", `日曜（${md(sun)}）の模試はある？`, "9:40〜12:20")}
    <div class="btns"><button class="btn primary wide" type="button" id="wkOk">これで決定</button></div>`, (el) => {
    const paint = () => {
      el.querySelectorAll(".yn[data-k]").forEach((b) => b.classList.toggle("on", ans[b.dataset.k] === (b.dataset.v === "1")));
      el.querySelectorAll("[data-off]").forEach((b) => { const j = jk[b.dataset.off]; b.classList.toggle("on", j.off); b.closest(".jrow").classList.toggle("isoff", j.off); });
    };
    el.querySelectorAll(".yn[data-k]").forEach((b) => b.onclick = () => { ans[b.dataset.k] = b.dataset.v === "1"; paint(); });
    el.querySelectorAll("[data-off]").forEach((b) => b.onclick = () => { const j = jk[b.dataset.off]; j.off = !j.off; paint(); });
    paint();
    $("wkOk").onclick = () => {
      for (const r of el.querySelectorAll(".jrow.wk")) {
        const j = jk[r.dataset.i];
        j.start = r.querySelector("[data-w=start]").value; j.end = r.querySelector("[data-w=end]").value;
        if (!j.off && !(j.start && j.end && toMin(j.end) > toMin(j.start))) { toast(DOW[j.dow] + "曜の塾の時間を確かめてね"); return; }
      }
      store.set(key, { ...ans, juku: jk });
      let removed = 0;
      const t0 = ymd(today0());
      for (let i = 0; i < 7; i++) {
        const d = addDays(mon, i); if (ymd(d) < t0) continue; // 過ぎた日はそのまま
        const rec = ymd(d) === ymd(cur) ? day : loadDay(d);
        removed += makeAuto(d, rec); store.set("day-" + ymd(d), rec);
      }
      day = loadDay(cur); closeSheet(); render();
      toast("今週の予定をつくりました" + (removed ? `（ぶつかった予定を${removed}件外しました）` : ""));
    };
  });
}

/* 年度のはじめに聞く：平日の予定の時間帯 */
function maybeAskYear() {
  if (S.rangeYear === fiscalYear(today0())) return false;
  const fy = fiscalYear(today0());
  openSheet(`<h2>${fy}年度の時間帯</h2><div class="sub">学校の日に予定を立てる時間を確かめてね（年度ごとに聞きます）</div>
    <div class="frow"><label>学校の日</label><input type="time" step="900" id="yStart" value="${S.wdStart}"> 〜 <input type="time" step="900" id="yEnd" value="${S.wdEnd}"></div>
    <p class="note">休みの日は 9:00〜22:00 です</p>
    <div class="btns"><button class="btn primary wide" type="button" id="yOk">これで決定</button></div>`, () => {
    $("yOk").onclick = () => {
      const a = $("yStart").value, z = $("yEnd").value;
      if (!(a && z && toMin(z) > toMin(a))) { toast("時間を確かめてね（終わりが始まりより後）"); return; }
      S.wdStart = a; S.wdEnd = z; S.rangeYear = fy; store.set("settings", S);
      const n = reapplyFuture(); day = loadDay(cur); closeSheet(); render();
      toast("決定しました" + (n ? `（時間帯の外の予定を${n}件外しました）` : ""));
      maybeAskWeek();
    };
  });
  return true;
}
function reapplyFuture() {
  let removed = 0;
  const t0 = ymd(today0());
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("kyou-day-") && k.slice(9) >= t0) keys.push(k.slice(9)); }
  for (const ds of keys) {
    const [y, mo, d] = ds.split("-").map(Number); const dt = new Date(y, mo - 1, d);
    const rec = store.get("day-" + ds, null); if (!rec) continue;
    removed += makeAuto(dt, rec); store.set("day-" + ds, rec);
  }
  return removed;
}
function startupAsk() { if (!maybeAskYear()) maybeAskWeek(); }

function swapSheet(b) {
  openSheet(`<h2>科目をかえる</h2><div class="sub">${fmt(b.s)}〜${fmt(b.s + b.d)}</div>
    <div class="subjects">${STUDY.map((t) => `<button class="chip" type="button" data-t="${t}" style="--c:${TYPES[t].c};--bg2:${TYPES[t].bg}">${TYPES[t].label}</button>`).join("")}</div>
    <div class="btns"><button class="btn wide" data-close type="button">やめる</button></div>`, (el) => {
    el.querySelectorAll(".chip").forEach((c) => c.onclick = () => { b.t = c.dataset.t; closeSheet(); saveDay(); render(); });
  });
}

/* ===== シート・トースト・スタンプ ===== */
function openSheet(html, bind) {
  const sh = $("sheet");
  sh.innerHTML = `<div class="panel">${html}</div>`;
  sh.hidden = false;
  sh.onclick = (e) => { if (e.target === sh || e.target.closest("[data-close]")) closeSheet(); };
  if (bind) bind(sh);
}
function closeSheet() { $("sheet").hidden = true; $("sheet").innerHTML = ""; }
let toastT = 0;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2400); }
function showStamp() {
  const s = $("stamp"); s.innerHTML = stampSvg(false); s.hidden = false; sfx("great");
  setTimeout(() => (s.hidden = true), 1100);
}
const sounds = {};
function sfx(n) { try { (sounds[n] ||= new Audio("sound/" + n + ".mp3")).currentTime = 0; sounds[n].play().catch(() => {}); } catch (e) {} }

/* ===== 設定 ===== */
function openSettings() {
  const sel = (name, val, opts) => `<select data-k="${name}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const mins = [30, 60, 90, 120, 150, 180, 210, 240].map((m) => [m, dur(m)]);
  const lens = [15, 30, 45, 60].map((m) => [m, m + "分"]);
  const jrow = (j, i) => `<div class="jrow" data-i="${i}">
      <select data-j="dow">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${Number(j.dow) === d ? "selected" : ""}>${DOW[d]}曜</option>`).join("")}</select>
      <input type="time" step="900" data-j="start" value="${j.start}"> 〜 <input type="time" step="900" data-j="end" value="${j.end}">
      <button class="x" type="button" data-del="${i}" aria-label="けす">×</button></div>`;
  const el = $("settings");
  el.innerHTML = `<div class="panel">
    <h2>設定 <button class="btn primary" type="button" id="saveSet">保存</button></h2>
    ${firstRun ? `<p class="note">はじめに、塾・ごはん・お風呂の時間を入れてね。入れた時間は毎日自動で予定に入ります。</p>` : ""}
    <div class="sec"><h3>学校の日の時間帯</h3><p class="note">この時間の中で予定を立てます（年度ごとに確認します）。休みの日は9:00〜22:00</p>
      <div class="frow"><input type="time" step="900" data-k="wdStart" value="${S.wdStart}"> 〜 <input type="time" step="900" data-k="wdEnd" value="${S.wdEnd}"></div></div>
    <div class="sec"><h3>1日の勉強時間</h3><p class="note">塾の宿題・学校の宿題もふくみます</p>
      <div class="frow"><label>塾のない日</label>${sel("studyMin", S.studyMin, mins)}</div>
      <div class="frow"><label>塾のある日</label>${sel("jukuStudyMin", S.jukuStudyMin, mins)}</div></div>
    <div class="sec"><h3>塾（毎週・${MAX_JUKU}件まで）</h3><p class="note">前後30分は移動・準備で自動的にあけます。時間は毎週はじめに確かめます</p>
      <div id="jlist">${S.juku.map(jrow).join("")}</div>
      <button class="btn wide" type="button" id="addJ">＋ 塾を追加</button></div>
    <div class="sec"><h3>ごはん・お風呂</h3><p class="note">毎日この時間に入ります（塾とかさなる日は塾の後へ）。その日の予定画面で15分ずつずらせます</p>
      <div class="frow"><label>夜ごはん</label><input type="time" step="900" data-k="dinner.start" value="${S.dinner.start}">${sel("dinner.dur", S.dinner.dur, lens)}</div>
      <div class="frow"><label>昼ごはん<br><small>（休みの日）</small></label><input type="time" step="900" data-k="lunch.start" value="${S.lunch.start}">${sel("lunch.dur", S.lunch.dur, lens)}</div>
      <div class="frow"><label>お風呂</label><input type="time" step="900" data-k="bath.start" value="${S.bath.start}">${sel("bath.dur", S.bath.dur, lens)}</div></div>
    <button class="btn wide" type="button" id="closeSet">保存しないでもどる</button>
  </div>`;
  el.hidden = false;
  const jl = () => [...el.querySelectorAll(".jrow")].map((r) => ({ dow: Number(r.querySelector("[data-j=dow]").value), start: r.querySelector("[data-j=start]").value, end: r.querySelector("[data-j=end]").value }));
  const rebindJ = () => el.querySelectorAll("[data-del]").forEach((x) => x.onclick = () => { x.closest(".jrow").remove(); });
  rebindJ();
  $("addJ").onclick = () => {
    if (el.querySelectorAll(".jrow").length >= MAX_JUKU) { toast(`塾は${MAX_JUKU}件までです`); return; }
    const div = document.createElement("div"); div.innerHTML = jrow({ dow: 1, start: "17:00", end: "19:00" }, Date.now());
    $("jlist").appendChild(div.firstElementChild); rebindJ();
  };
  $("closeSet").onclick = () => { el.hidden = true; };
  $("saveSet").onclick = () => {
    const ns = JSON.parse(JSON.stringify(S));
    el.querySelectorAll("[data-k]").forEach((x) => {
      const [k1, k2] = x.dataset.k.split(".");
      const v = x.tagName === "SELECT" ? Number(x.value) : x.value;
      if (k2) ns[k1][k2] = v; else ns[k1] = v;
    });
    ns.juku = jl().filter((j) => j.start && j.end && toMin(j.end) > toMin(j.start));
    if (jl().length !== ns.juku.length) { toast("塾の時間を確かめてね（終わりが始まりより後）"); return; }
    if (!(ns.wdStart && ns.wdEnd && toMin(ns.wdEnd) > toMin(ns.wdStart))) { toast("学校の日の時間帯を確かめてね"); return; }
    if (firstRun || ns.wdStart !== S.wdStart || ns.wdEnd !== S.wdEnd) ns.rangeYear = fiscalYear(today0());
    const jukuChanged = JSON.stringify(ns.juku) !== JSON.stringify(S.juku);
    S = ns; store.set("settings", S);
    // 塾の登録を変えたら、今週の確認はやり直し（設定どおりにもどす）
    if (jukuChanged) {
      const w = store.get("wk-" + ymd(mondayOf(today0())), null);
      if (w) { delete w.juku; store.set("wk-" + ymd(mondayOf(today0())), w); }
    }
    // きょうから先の、もう作った日にも反映する
    const removed = reapplyFuture();
    day = loadDay(cur);
    el.hidden = true; render();
    toast("保存しました" + (removed ? `（ぶつかった予定を${removed}件外しました）` : ""));
    startupAsk();
  };
}

/* ===== 日付の移動 ===== */
function go(d) { cur = d; day = loadDay(cur); picked = null; moving = null; closeSheet(); render(); scrollStart(); }
function scrollStart() {
  requestAnimationFrame(() => {
    const now = $("nowLine");
    if (now) { const r = now.getBoundingClientRect(); window.scrollBy(0, r.top - window.innerHeight * 0.35); }
    else window.scrollTo(0, 0);
  });
}
$("prevBtn").onclick = () => go(addDays(cur, -1));
$("nextBtn").onclick = () => go(addDays(cur, 1));
$("dateBtn").onclick = () => go(today0());
$("setBtn").onclick = openSettings;
// 日付がかわったら、きょうに合わせる・いまの線を動かす
let lastDay = ymd(today0());
setInterval(() => {
  if (ymd(today0()) !== lastDay) { lastDay = ymd(today0()); go(today0()); startupAsk(); }
  else if ($("sheet").hidden && !picked && !moving) renderTimeline();
}, 60000);

render();
scrollStart();
if (firstRun) openSettings(); else startupAsk();

/* ===== オフラインで使うしくみ ===== */
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").then((reg) => {
    const ask = (w) => { $("update").hidden = false; $("updateBtn").onclick = () => w.postMessage("skip"); };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
}
