/* きょうの予定 — 放課後・休日の予定ボード（試作 第1版）
   データはこの端末の中（localStorage）だけに保存する。 */
"use strict";
const APP_VERSION = "2026-12-12e"; // sw.js の VERSION と同じにする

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
  custom: { label: "＋ほかの予定", cat: "fun", c: "#5b7083", bg: "#e7edf2" },
};
const STUDY = ["koku", "suu", "ri", "sha", "ei", "eiapp", "jukuhw", "gakuhw"];
const OTHER = ["juku", "tv", "pc", "cook", "free", "custom"];
const STEP = 15;           // 15分きざみ
const UNIT = 30;           // 置くときは30分
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DOW = ["日", "月", "火", "水", "木", "金", "土"];

/* ===== 保存 ===== */
const store = {
  get(k, d) { try { const v = localStorage.getItem("kyou-" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("kyou-" + k, JSON.stringify(v)); } catch (e) { toast("保存できませんでした"); } },
};
const DEFAULT_SETTINGS = {
  studyMin: 120, jukuStudyMin: 60,
  wdStart: "17:00", wdEnd: "22:00",   // 平日（学校の日）の時間帯。年度ごとに確認する（wdStart は土日を学校の日にしたとき用）
  wdStartByDow: { 1: "17:00", 2: "16:00", 3: "16:00", 4: "17:00", 5: "17:00" }, // 曜日ごとの開始
  juku: [ // 初期の塾（火・木・金）
    { dow: 2, start: "16:30", end: "17:30" },
    { dow: 4, start: "19:30", end: "20:30" },
    { dow: 5, start: "20:00", end: "21:00" },
  ],
  dinner: { start: "18:30", dur: 30 },
  lunch: { start: "12:00", dur: 45 },
  bath: { start: "20:30", dur: 30 },
  screenLimit: 60,
  daily: ["suu", "ei", "eiapp"],   // 毎日やる科目（自動で1コマずつ入る。3つまで）
};
let S = Object.assign({}, DEFAULT_SETTINGS, store.get("settings", {}));
const needRangeMigrate = !firstRunCheck() && !(store.get("settings", {}) || {}).wdStartByDow; // 曜日ごとの開始ができる前の版から
function firstRunCheck() { return !store.get("settings", null); }
S.wdStartByDow = Object.assign({}, DEFAULT_SETTINGS.wdStartByDow, S.wdStartByDow || {});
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
const wdStartOf = (dow) => S.wdStartByDow[dow] || S.wdStart;
function range(date, rec) { return isOff(date, rec) ? [9 * 60, 22 * 60] : [toMin(wdStartOf(date.getDay())), toMin(S.wdEnd)]; }
/* 学校の日の時間帯の入力欄（曜日ごとの開始＋共通の終わり） */
function rangeFields() {
  return [1, 2, 3, 4, 5].map((d) => `<div class="frow"><label>${DOW[d]}曜の開始</label><input type="time" step="900" data-r="${d}" value="${wdStartOf(d)}"></div>`).join("")
    + `<div class="frow"><label>終わり（毎日）</label><input type="time" step="900" data-r="end" value="${S.wdEnd}"></div>`;
}
function readRange(el) {
  const by = {}, end = el.querySelector("[data-r=end]").value;
  for (const d of [1, 2, 3, 4, 5]) {
    const v = el.querySelector(`[data-r="${d}"]`).value;
    if (!(v && end && toMin(end) > toMin(v))) { toast(`${DOW[d]}曜の時間帯を確かめてね（終わりが始まりより後）`); return null; }
    by[d] = v;
  }
  return { by, end };
}
const MAX_JUKU = 5;
const fiscalYear = (d) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1); // 4月はじまり

function loadDay(date) {
  const key = "day-" + ymd(date);
  let rec = store.get(key, null);
  if (!rec) { rec = { blocks: [] }; makeAuto(date, rec); store.set(key, rec); }
  else if (ymd(date) >= ymd(today0()) && !sameSet(rec.seeded, dailyFor(date))) {
    makeAuto(date, rec); store.set(key, rec); // 毎日やる科目を変えたとき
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
  // 毎日やる科目からはずした科目は消す（できたスタンプがあるもの・科目をかえたものは残す）
  const sel = dailyFor(date);
  rec.blocks = rec.blocks.filter((b) => !(b.seed && b.t === b.seed && !sel.includes(b.seed) && !b.done));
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
    if (overlaps(out, s, e - s)) continue; // 同じ時間の塾が2つあるときは1つだけ
    out.push({ id: newId(), t: j.t, s, d: e - s, auto: true, name: j.name });
  }
  // 前後30分の移動・準備（ほかの塾とかさならない分だけ。塾が続くときは間の時間だけ）
  for (const o of out.slice()) {
    const b0 = Math.max(a, o.s - 30), e1 = Math.min(z, o.s + o.d + 30);
    let st = o.s; while (st - 5 >= b0 && !overlaps(out, st - 5, 5)) st -= 5;
    if (st < o.s) out.push({ id: newId(), t: "move", s: st, d: o.s - st, auto: true });
    const e = o.s + o.d; let en = e; while (en + 5 <= e1 && !overlaps(out, en, 5)) en += 5;
    if (en > e) out.push({ id: newId(), t: "move", s: e, d: en - e, auto: true });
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
  // 毎日やる科目（3つまで）は1コマずつ、空いているところへ自動で入れる（はじめての日・新しく選んだとき・外れたとき）
  // seeded：その日にもう入れたことのある科目（自分で消したものは入れ直さない）
  const done_ = rec.seeded === true ? ["suu", "ei"] : (rec.seeded || []);
  const seeds = sel.filter((t) => !done_.includes(t)).concat(lostSeeds.filter((t) => sel.includes(t)));
  for (const t of seeds) placeFirstFree(rec, t, a, z);
  rec.seeded = sel.slice();
  return removed;
}

const MAX_DAILY = 3;
/* その週の「毎日やる科目」。週のはじめの確認で選ぶ。まだなら前の週に選んだもの（はじめは数学・英語・英単語） */
function dailyFor(date) {
  const wk = store.get("wk-" + ymd(mondayOf(date)), null);
  return wk && Array.isArray(wk.daily) ? wk.daily : S.daily;
}
const sameSet = (x, y) => Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((t) => y.includes(t));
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
  flag.innerHTML = `<button class="chipbtn ${off ? "on" : ""}" type="button" id="offBtn">${off ? "休みの日（9:00〜22:00）" : `学校の日（${fmt(range(cur, day)[0])}〜${fmt(range(cur, day)[1])}）`}</button><span>タップで切りかえ</span>`;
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
  const name = esc(b.name || T.label);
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
  else if (moving) { h.innerHTML = `<span>「${esc(moving.name || TYPES[moving.t].label)}」をうごかす先をタップ</span><button type="button" id="hintX">やめる</button>`; h.hidden = false; }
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
  if (t === "custom") { // 名前を入れる予定（その日だけ）
    const x = fitsAt(t, s);
    if (x == null) { toast("そこには入りません。空いている時間をえらんでね"); return; }
    askLabel("", (name) => { day.blocks.push({ id: newId(), t, s: x, d: UNIT, name }); sfx("place"); saveDay(); render(); });
    return;
  }
  // 自分で置くときは休憩のきまりなし（休憩を自動で入れるのは、毎日やる科目の自動配置だけ）
  if (TYPES[t].cat === "study") {
    const x = fitsAt(t, s);
    if (x == null) { toast("そこには入りません。空いている時間をえらんでね"); return; }
    day.blocks.push({ id: newId(), t, s: x, d: UNIT });
  } else {
    if ((t === "tv" || t === "pc") && screenUsed(t) + UNIT > S.screenLimit) {
      toast("テレビとパソコンは合わせて1日1時間まで"); return;
    }
    const x = fitsAt(t, s);
    if (x == null) { toast("そこには入りません。空いている時間をえらんでね"); return; }
    day.blocks.push({ id: newId(), t, s: x, d: UNIT });
  }
  sfx("place");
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
    const ok = t === "juku" ? true : fitsAt(t, m) != null;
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
  const T = TYPES[b.t], name = esc(b.name || T.label);
  const range_ = `${fmt(b.s)}〜${fmt(b.s + b.d)}（${dur(b.d)}）`;
  let html = `<h2>${name}</h2><div class="sub">${range_}</div><div class="btns">`;
  if (T.cat === "study" || T.cat === "fun") {
    html += b.done ? `<button class="btn wide" data-a="undone" type="button">スタンプをとりけす</button>`
      : `<button class="btn done wide" data-a="done" type="button">できた！</button>`;
  }
  if (T.cat === "study") html += `<button class="btn wide" data-a="swap" type="button">科目をかえる</button>`;
  if (T.cat === "study" || T.cat === "fun") html += `<button class="btn" data-a="minus" type="button">− 15分みじかく</button><button class="btn" data-a="plus" type="button">＋ 15分ながく</button>`;
  if (b.t === "meal" || b.t === "bath" || b.t === "brk" || b.t === "move") html += `<button class="btn" data-a="up" type="button">▲ 15分はやく</button><button class="btn" data-a="down" type="button">▼ 15分おそく</button>`;
  if (b.t === "custom") html += `<button class="btn wide" data-a="rename" type="button">名前をかえる</button>`;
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
  else if (a === "rename") { askLabel(b.name || "", (name) => { b.name = name; saveDay(); render(); }); return; }
  else if (a === "plus") { // 15分ずつのばす
    const nd = b.d + STEP;
    if ((b.t === "tv" || b.t === "pc") && screenUsed(b.t) + STEP > S.screenLimit) { toast("テレビとパソコンは合わせて1日1時間まで"); return; }
    if (!fits(b.s, nd, b.id)) { toast("あとの時間が空いていません"); return; }
    b.d = nd; saveDay(); render(); openBlock(b); return;
  } else if (a === "minus") { // 15分ずつちぢめる（15分まで）
    if (b.d <= STEP) { toast("これ以上みじかくできません"); return; }
    b.d -= STEP; saveDay(); render(); openBlock(b); return;
  }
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

/* 科目ごとの表（予定・できた） */
function weekTable(wk) {
  const max = Math.max(60, ...STUDY.map((t) => wk.by[t].plan));
  const rows = STUDY.map((t) => {
    const r = wk.by[t], T = TYPES[t];
    return `<tr><th><span class="dot" style="background:${T.c}"></span>${T.label}</th>
      <td class="wbar"><div class="bar big">${r.plan ? `<i class="plan" style="width:${(r.plan / max) * 100}%;background:${T.bg};border:1px solid ${T.c}"></i>` : ""}${r.done ? `<i class="done" style="width:${(r.done / max) * 100}%;background:${T.c}"></i>` : ""}</div></td>
      <td class="num">${r.plan ? dur(r.plan) : "−"}</td><td class="num">${r.done ? dur(r.done) : "−"}</td></tr>`;
  }).join("");
  return `<table class="wtable"><thead><tr><th>科目</th><th></th><th class="num">予定</th><th class="num">できた</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th>合計</th><td></td><td class="num">${dur(wk.plan)}</td><td class="num">${dur(wk.done)}</td></tr></tfoot></table>`;
}
const mdw = (mon) => { const e = addDays(mon, 6); return `${mon.getMonth() + 1}/${mon.getDate()}（月）〜${e.getMonth() + 1}/${e.getDate()}（日）`; };

/* 過ぎた週の記録（保存してある日だけで数える。新しく日を作らない） */
function recordOf(mon) {
  let plan = 0, done = 0, any = false;
  const by = {}; STUDY.forEach((t) => (by[t] = { plan: 0, done: 0 }));
  for (let i = 0; i < 7; i++) {
    const rec = store.get("day-" + ymd(addDays(mon, i)), null); if (!rec) continue;
    for (const b of rec.blocks) if (isStudy(b)) { any = true; plan += b.d; by[b.t].plan += b.d; if (b.done) { done += b.d; by[b.t].done += b.d; } }
  }
  return { plan, done, by, mon, any };
}
function openRecord(mon, onOk) {
  const r = recordOf(mon);
  const oldest = mondayOf(keepFrom()), last = addDays(mondayOf(today0()), -7);
  const canPrev = !onOk && addDays(mon, -7) >= oldest, canNext = !onOk && addDays(mon, 7) <= last;
  openSheet(`<h2>${ymd(mon) === ymd(last) ? "先週の勉強の記録" : "勉強の記録"}</h2><div class="sub">${mdw(mon)}</div>
    ${!onOk ? `<div class="recnav"><button class="btn" type="button" id="recPrev" ${canPrev ? "" : "disabled"}>◀ 前の週</button><button class="btn" type="button" id="recNext" ${canNext ? "" : "disabled"}>次の週 ▶</button></div>` : ""}
    ${r.any ? weekTable(r) + `<p class="note">「できた」はスタンプを押したコマの合計です</p>` : `<p class="note">この週の勉強の記録はありません</p>`}
    <div class="btns"><button class="btn primary wide" type="button" id="recOk">OK</button></div>`, () => {
    $("recOk").onclick = () => { closeSheet(); if (onOk) onOk(); };
    if (!onOk) {
      if (canPrev) $("recPrev").onclick = () => openRecord(addDays(mon, -7));
      if (canNext) $("recNext").onclick = () => openRecord(addDays(mon, 7));
    }
  });
}
/* 週のはじめに一度だけ、先週の記録を見せる */
function maybeReport(next) {
  const key = "rep-" + ymd(mondayOf(today0()));
  if (store.get(key, null)) { next(); return; }
  store.set(key, 1);
  const last = addDays(mondayOf(today0()), -7);
  if (!recordOf(last).any) { next(); return; }
  openRecord(last, next);
}

/* 保存しておく期間：3か月。それより前の日の予定は自動で消す */
function keepFrom() { const d = today0(); d.setMonth(d.getMonth() - 3); return d; }
function cleanupOld() {
  const cut = ymd(keepFrom()), cutWeek = ymd(mondayOf(keepFrom())), del = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i); if (!k) continue;
    if (k.startsWith("kyou-day-") && k.slice(9) < cut) del.push(k);
    else if ((k.startsWith("kyou-wk-") || k.startsWith("kyou-rep-")) && k.slice(k.indexOf("-", 5) + 1) < cutWeek) del.push(k);
  }
  try { del.forEach((k) => localStorage.removeItem(k)); } catch (e) {}
}

function openWeek() {
  const wk = weekStats();
  openSheet(`<h2>今週の勉強</h2><div class="sub">${mdw(wk.mon)}　置いたコマの合計</div>
    ${weekTable(wk)}
    <p class="note">1日の勉強時間の目安を合わせると ${dur(wk.target)}（予定との差 ${wk.plan >= wk.target ? "なし" : dur(wk.target - wk.plan) + " たりない"}）</p>
    <div class="btns"><button class="btn wide" type="button" id="wkCopy">先週の予定をコピー（きょうから日曜まで）</button>
    <button class="btn wide" type="button" id="wkAsk">塾の時間・土曜の塾・日曜の模試を変える</button><button class="btn wide" data-close type="button">とじる</button></div>`, (el) => {
    el.querySelector("#wkAsk").onclick = () => askWeek(wk.mon);
    el.querySelector("#wkCopy").onclick = () => {
      const cp = copyLastWeek(wk.mon);
      day = loadDay(cur); closeSheet(); render();
      toast(!cp.found ? "コピーする先週の予定がありません" : (cp.added || cp.skipped) ? `先週から${cp.added}コマ入れました` + (cp.skipped ? `（${cp.skipped}コマは空いていなくて入れられませんでした）` : "") : "先週の予定はもう入っています");
    };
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
  const jrow = (j, i) => {
    const head = j.extra
      ? `<span class="jd"><select data-w="dow">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${Number(j.dow) === d ? "selected" : ""}>${DOW[d]}（${md(addDays(mon, order(d)))}）</option>`).join("")}</select>
         <label class="wkreg"><input type="checkbox" data-w="reg">毎週の塾として登録</label></span>`
      : `<span class="jd">${DOW[j.dow]}（${md(addDays(mon, order(j.dow)))}）</span>`;
    return `<div class="jrow wk" data-i="${i}">${head}
      <input type="time" step="300" data-w="start" value="${j.start}"> 〜 <input type="time" step="300" data-w="end" value="${j.end}">
      <button class="btn yn off" type="button" data-off="${i}">${j.extra ? "けす" : "休み"}</button></div>`;
  };
  const jrows = jk.map(jrow).join("");
  const q = (k, title, note, yes = "ある", no = "ない") => `<div class="sec"><h3>${title}</h3><p class="note">${note}</p>
    <div class="btns"><button class="btn yn" type="button" data-k="${k}" data-v="1">${yes}</button><button class="btn yn" type="button" data-k="${k}" data-v="0">${no}</button></div></div>`;
  ans.copyLast = false;
  const daily = (Array.isArray(prev.daily) ? prev.daily : S.daily).slice();
  const dchips = STUDY.map((t) => `<button class="chip dchip" type="button" data-dt="${t}" style="--c:${TYPES[t].c};--bg2:${TYPES[t].bg}">${TYPES[t].label}</button>`).join("");
  openSheet(`<h2>今週の予定をつくる</h2><div class="sub">${md(mon)}（月）〜${md(sun)}（日）</div>
    <div class="sec"><h3>毎日やる科目（${MAX_DAILY}つまで）</h3><p class="note">選んだ科目は毎日1コマずつ自動で入ります。ほかの科目は自分で置いてね</p>
      <div class="subjects" id="wkDaily">${dchips}</div></div>
    <div class="sec"><h3>今週の塾の時間</h3><p class="note">ちがう日は時間を直してね。お休みなら「休み」をタップ</p>
      <div id="wkJ">${jrows}</div><p class="note" id="wkNone" ${jk.length ? "hidden" : ""}>登録している塾はありません</p>
      <button class="btn wide" type="button" id="wkAdd">＋ 塾を追加</button></div>
    ${q("satJuku", `土曜（${md(sat)}）の塾はある？`, "17:30〜18:50　前後30分は移動・準備")}
    ${q("sunMoshi", `日曜（${md(sun)}）の模試はある？`, "9:40〜12:20　前後30分は移動・準備")}
    ${q("copyLast", "先週の予定をコピーする？", "先週、自分で置いた科目やテレビなどを、同じ曜日の同じ時間に入れます", "する", "しない")}
    <div class="btns"><button class="btn primary wide" type="button" id="wkOk">これで決定</button></div>`, (el) => {
    const paint = () => {
      el.querySelectorAll(".yn[data-k]").forEach((b) => b.classList.toggle("on", ans[b.dataset.k] === (b.dataset.v === "1")));
      el.querySelectorAll("[data-off]").forEach((b) => { const j = jk[b.dataset.off]; b.classList.toggle("on", j.off); b.closest(".jrow").classList.toggle("isoff", j.off); });
    };
    el.querySelectorAll(".yn[data-k]").forEach((b) => b.onclick = () => { ans[b.dataset.k] = b.dataset.v === "1"; paint(); });
    const bindOff = () => el.querySelectorAll("[data-off]").forEach((b) => b.onclick = () => {
      const j = jk[b.dataset.off];
      if (j.extra) { j.gone = true; b.closest(".jrow").remove(); return; } // 追加した塾は消す
      j.off = !j.off; paint();
    });
    bindOff(); paint();
    const paintD = () => el.querySelectorAll(".dchip").forEach((c) => c.classList.toggle("sel", daily.includes(c.dataset.dt)));
    el.querySelectorAll(".dchip").forEach((c) => c.onclick = () => {
      const t = c.dataset.dt, i = daily.indexOf(t);
      if (i >= 0) daily.splice(i, 1);
      else if (daily.length >= MAX_DAILY) { toast(`毎日やる科目は${MAX_DAILY}つまでです。先にどれかをはずしてね`); return; }
      else daily.push(t);
      paintD();
    });
    paintD();
    $("wkAdd").onclick = () => {
      const j = { dow: 1, start: "17:00", end: "19:00", off: false, extra: true };
      jk.push(j);
      const div = document.createElement("div"); div.innerHTML = jrow(j, jk.length - 1);
      $("wkJ").appendChild(div.firstElementChild); $("wkNone").hidden = true; bindOff();
    };
    $("wkOk").onclick = () => {
      const reg = [];
      for (const r of el.querySelectorAll(".jrow.wk")) {
        const j = jk[r.dataset.i];
        j.start = r.querySelector("[data-w=start]").value; j.end = r.querySelector("[data-w=end]").value;
        if (j.extra) { j.dow = Number(r.querySelector("[data-w=dow]").value); if (r.querySelector("[data-w=reg]").checked) reg.push(j); }
        if (!j.off && !(j.start && j.end && toMin(j.end) > toMin(j.start))) { toast(DOW[j.dow] + "曜の塾の時間を確かめてね"); return; }
      }
      if (S.juku.length + reg.length > MAX_JUKU) { toast(`毎週の塾は${MAX_JUKU}件までです（いま${S.juku.length}件）`); return; }
      if (reg.length) { // 毎週の塾として設定にも入れる
        S.juku = S.juku.concat(reg.map((j) => ({ dow: j.dow, start: j.start, end: j.end })));
        store.set("settings", S);
      }
      const list = jk.filter((j) => !j.gone).map(({ dow, start, end, off }) => ({ dow, start, end, off }));
      const { copyLast, ...keep } = ans;
      store.set(key, { ...keep, juku: list, daily: daily.slice() });
      S.daily = daily.slice(); store.set("settings", S); // 次の週もこの選び方から始める
      let removed = 0;
      const t0 = ymd(today0());
      for (let i = 0; i < 7; i++) {
        const d = addDays(mon, i); if (ymd(d) < t0) continue; // 過ぎた日はそのまま
        const rec = ymd(d) === ymd(cur) ? day : loadDay(d);
        removed += makeAuto(d, rec); store.set("day-" + ymd(d), rec);
      }
      const cp = copyLast ? copyLastWeek(mon) : null;
      day = loadDay(cur); closeSheet(); render();
      toast("今週の予定をつくりました" + (removed ? `（ぶつかった予定を${removed}件外しました）` : "") + (cp ? `。先週から${cp.added}コマ入れました` + (cp.skipped ? `（${cp.skipped}コマは空いていなくて入れられませんでした）` : "") : ""));
    };
  });
}

/* 先週の同じ曜日に自分で置いた予定（自動で入ったもの以外）を、きょうから日曜までに写す */
function copyLastWeek(mon) {
  let added = 0, skipped = 0, found = 0;
  const t0 = ymd(today0());
  for (let i = 0; i < 7; i++) {
    const d = addDays(mon, i); if (ymd(d) < t0) continue;
    const src = store.get("day-" + ymd(addDays(d, -7)), null); if (!src) continue;
    const rec = ymd(d) === ymd(cur) ? day : loadDay(d);
    const [a, z] = range(d, rec);
    for (const b of src.blocks.filter((x) => !x.auto && !x.seed && x.t !== "custom").sort((x, y) => x.s - y.s)) {
      // 同じものがもう入っていれば（2回押したとき）数えない
      found++;
      if (rec.blocks.some((x) => x.t === b.t && x.s === b.s && x.d === b.d)) continue;
      if (b.s < a || b.s + b.d > z || overlaps(rec.blocks, b.s, b.d)) { skipped++; continue; }
      rec.blocks.push({ id: newId(), t: b.t, s: b.s, d: b.d, ...(b.name ? { name: b.name } : {}) });
      added++;
    }
    store.set("day-" + ymd(d), rec);
  }
  return { added, skipped, found };
}

/* ===== データの書き出し・読み込み ===== */
function exportData() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("kyou-")) data[k] = localStorage.getItem(k); }
  const body = JSON.stringify({ app: "kyou-no-yotei", version: 1, exported: new Date().toISOString(), data }, null, 1);
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const a = document.createElement("a");
  const t = new Date();
  a.href = url; a.download = `きょうの予定_${ymd(t).replace(/-/g, "")}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast("ファイルに書き出しました（ダウンロードを見てね）");
}
function importData(file) {
  const r = new FileReader();
  r.onload = () => {
    let obj; try { obj = JSON.parse(r.result); } catch (e) { obj = null; }
    if (!obj || obj.app !== "kyou-no-yotei" || !obj.data) { toast("このアプリのファイルではありません"); return; }
    const n = Object.keys(obj.data).filter((k) => k.startsWith("kyou-day-")).length;
    openSheet(`<h2>データを読み込む</h2><div class="sub">${(obj.exported || "").slice(0, 10)} に書き出したファイル（${n}日分）</div>
      <p class="note">いまこのスマホにある予定と設定は、ファイルの内容に置きかわります。元にはもどせません。</p>
      <div class="btns"><button class="btn primary wide" type="button" id="impOk">置きかえる</button><button class="btn wide" data-close type="button">やめる</button></div>`, () => {
      $("impOk").onclick = () => {
        try {
          const old = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("kyou-")) old.push(k); }
          old.forEach((k) => localStorage.removeItem(k));
          for (const [k, v] of Object.entries(obj.data)) if (k.startsWith("kyou-") && typeof v === "string") localStorage.setItem(k, v);
          location.reload();
        } catch (e) { toast("読み込めませんでした"); }
      };
    });
  };
  r.readAsText(file);
}

/* アラームの目安：曜日ごとの開始10分前を、同じ時刻どうしでまとめて書く */
function alarmText() {
  const g = {};
  for (const d of [1, 2, 3, 4, 5]) { const t = fmt(toMin(wdStartOf(d)) - 10); (g[t] ||= []).push(DOW[d]); }
  return Object.entries(g).sort((a, b) => toMin(a[0]) - toMin(b[0])).map(([t, ds]) => `${ds.join("・")} <b>${t}</b>`).join("、");
}

/* 年度のはじめに聞く：平日の予定の時間帯 */
function maybeAskYear() {
  if (S.rangeYear === fiscalYear(today0())) return false;
  const fy = fiscalYear(today0());
  openSheet(`<h2>${fy}年度の時間帯</h2><div class="sub">学校の日に予定を立てる時間を確かめてね（年度ごとに聞きます）</div>
    ${rangeFields()}
    <p class="note">休みの日は 9:00〜22:00 です</p>
    <div class="btns"><button class="btn primary wide" type="button" id="yOk">これで決定</button></div>`, (el) => {
    $("yOk").onclick = () => {
      const r = readRange(el); if (!r) return;
      S.wdStartByDow = r.by; S.wdEnd = r.end; S.rangeYear = fy; store.set("settings", S);
      const n = reapplyFuture(); day = loadDay(cur); closeSheet(); render();
      toast("決定しました" + (n ? `（時間帯の外の予定を${n}件外しました）` : ""));
      maybeReport(maybeAskWeek);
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
function startupAsk() { if (!maybeAskYear()) maybeReport(maybeAskWeek); }

/* 予定の名前を入れる（「ほかの予定」用） */
function askLabel(cur0, done) {
  openSheet(`<h2>予定の名前</h2><div class="sub">きょうだけの予定に名前をつけてね（12文字まで）</div>
    <input type="text" id="lblIn" class="txt" maxlength="12" value="${esc(cur0)}" placeholder="例：歯医者、友だちと遊ぶ" enterkeyhint="done">
    <div class="btns" style="margin-top:12px"><button class="btn primary wide" type="button" id="lblOk">決定</button><button class="btn wide" data-close type="button">やめる</button></div>`, () => {
    const inp = $("lblIn");
    const ok = () => { const v = inp.value.trim(); if (!v) { toast("名前を入れてね"); return; } closeSheet(); done(v); };
    $("lblOk").onclick = ok;
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
    setTimeout(() => inp.focus(), 50);
  });
}

function swapSheet(b) {
  openSheet(`<h2>科目をかえる</h2><div class="sub">${fmt(b.s)}〜${fmt(b.s + b.d)}</div>
    <div class="subjects">${STUDY.map((t) => `<button class="chip" type="button" data-t="${t}" style="--c:${TYPES[t].c};--bg2:${TYPES[t].bg}">${TYPES[t].label}</button>`).join("")}</div>
    <div class="btns"><button class="btn wide" data-close type="button">やめる</button></div>`, (el) => {
    el.querySelectorAll(".chip").forEach((c) => c.onclick = () => { b.t = c.dataset.t; if (b.seed && b.t !== b.seed) delete b.seed; closeSheet(); saveDay(); render(); });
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
  const s = $("stamp"); s.innerHTML = stampSvg(false); s.hidden = false; sfx("done");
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
      ${rangeFields()}</div>
    <div class="sec"><h3>毎日やる科目（${MAX_DAILY}つまで）</h3><p class="note">選んだ科目は毎日1コマずつ自動で入ります。週のはじめの確認でも変えられます</p>
      <div class="subjects">${STUDY.map((t) => `<button class="chip dchip" type="button" data-st="${t}" style="--c:${TYPES[t].c};--bg2:${TYPES[t].bg}">${TYPES[t].label}</button>`).join("")}</div></div>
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
    <div class="sec"><h3>勉強の記録</h3><p class="note">週ごとに、どの科目を何時間勉強したかを見られます（3か月前まで）</p>
      <button class="btn wide" type="button" id="recBtn">先週の記録を見る</button></div>
    <div class="sec"><h3>データの保存</h3><p class="note">過ぎた日の予定は3か月たつと自動で消えます。</p><p class="note">予定と設定はこのスマホの中だけにあります。機種変更の前などにファイルへ書き出しておくと、あとで読みこんで元にもどせます</p>
      <div class="btns"><button class="btn" type="button" id="expBtn">書き出す</button><button class="btn" type="button" id="impBtn">読みこむ</button></div>
      <input type="file" id="impFile" accept=".json,application/json" hidden></div>
    <div class="sec"><h3>ヒント：決まった時間にアプリを開くには</h3>
      <p class="note">このアプリは自分で起動できません。スマホの機能で、予定の始まる10分前に知らせるようにしましょう</p>
      <ul class="tips">
        <li><b>時計アプリのアラーム</b>：学校の日は ${alarmText()}、休みの日は <b>8:50</b> にアラームをかけ、名前を「きょうの予定をひらく」にする</li>
        <li><b>Galaxyの場合</b>：設定 → モードとルーチン → ルーチン で、時刻を条件にして「アプリを開く」でこのアプリを選ぶと、自動で開けます（アプリ一覧に出ているときだけ）</li>
        <li>このアプリのアイコンをホーム画面の1ページ目に置くと、すぐ開けます</li>
      </ul></div>
    <p class="note ver">アプリの版：${APP_VERSION}</p>
    <div class="btns"><button class="btn primary" type="button" id="saveSet2">保存</button><button class="btn" type="button" id="closeSet">保存しないでもどる</button></div>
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
  // 毎日やる科目（いまの週の選び方を出す）
  const sdaily = dailyFor(today0()).slice();
  const paintS = () => el.querySelectorAll("[data-st]").forEach((c) => c.classList.toggle("sel", sdaily.includes(c.dataset.st)));
  el.querySelectorAll("[data-st]").forEach((c) => c.onclick = () => {
    const t = c.dataset.st, i = sdaily.indexOf(t);
    if (i >= 0) sdaily.splice(i, 1);
    else if (sdaily.length >= MAX_DAILY) { toast(`毎日やる科目は${MAX_DAILY}つまでです。先にどれかをはずしてね`); return; }
    else sdaily.push(t);
    paintS();
  });
  paintS();
  $("expBtn").onclick = exportData;
  $("recBtn").onclick = () => { el.hidden = true; openRecord(addDays(mondayOf(today0()), -7)); };
  $("impBtn").onclick = () => $("impFile").click();
  $("impFile").onchange = (e) => { const f = e.target.files[0]; if (f) { el.hidden = true; importData(f); } e.target.value = ""; };
  $("saveSet2").onclick = () => $("saveSet").onclick();
  $("saveSet").onclick = () => {
    const ns = JSON.parse(JSON.stringify(S));
    ns.daily = sdaily.slice();
    el.querySelectorAll("[data-k]").forEach((x) => {
      const [k1, k2] = x.dataset.k.split(".");
      const v = x.tagName === "SELECT" ? Number(x.value) : x.value;
      if (k2) ns[k1][k2] = v; else ns[k1] = v;
    });
    ns.juku = jl().filter((j) => j.start && j.end && toMin(j.end) > toMin(j.start));
    if (jl().length !== ns.juku.length) { toast("塾の時間を確かめてね（終わりが始まりより後）"); return; }
    const r = readRange(el); if (!r) return;
    ns.wdStartByDow = r.by; ns.wdEnd = r.end;
    if (firstRun || JSON.stringify(r.by) !== JSON.stringify(S.wdStartByDow) || r.end !== S.wdEnd) ns.rangeYear = fiscalYear(today0());
    const jukuChanged = JSON.stringify(ns.juku) !== JSON.stringify(S.juku);
    S = ns; store.set("settings", S);
    // 毎日やる科目は、いまの週にもすぐ反映する
    const wkKey = "wk-" + ymd(mondayOf(today0())), w0 = store.get(wkKey, null);
    if (w0 && !sameSet(w0.daily, S.daily)) { w0.daily = S.daily.slice(); store.set(wkKey, w0); }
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
function scrollStart() { requestAnimationFrame(() => window.scrollTo(0, 0)); } // いつも始まりの時刻から見せる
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

cleanupOld();
if (needRangeMigrate) { store.set("settings", S); reapplyFuture(); day = loadDay(cur); }
render();
scrollStart();
if (firstRun) openSettings(); else startupAsk();

/* ===== オフラインで使うしくみ ===== */
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    const ask = (w) => { $("update").hidden = false; $("updateBtn").onclick = () => w.postMessage("skip"); };
    // アプリを開きなおしたとき（裏から戻ったときも）に新しい版があるか確かめる
    const check = () => reg.update().catch(() => {});
    check();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
}
