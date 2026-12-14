// 表示用の計算（純関数）。日付・自動ステータス・残高・カレンダー色
import type { Balance, CalEvent, Contest, Ledger, LedgerItem, Task, TaskBreakdown } from './types';

export const DOW = ['日', '月', '火', '水', '木', '金', '土'];

export function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const pad = (n: number) => (n < 10 ? '0' : '') + n;
export function parseDate(s: string): Date | null {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
export function addDays(s: string, n: number): string {
  const d = parseDate(s)!;
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function daysUntil(s: string, from = todayStr()): number {
  const a = parseDate(from), b = parseDate(s);
  if (!a || !b) return NaN;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
export function fmtMD(s: string): string { const d = parseDate(s); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ''; }
export function fmtDow(s: string): string { const d = parseDate(s); return d ? DOW[d.getDay()] : ''; }
export function fmtDay(s: string): number { const d = parseDate(s); return d ? d.getDate() : 0; }
export function fmtLong(s: string): string { const d = parseDate(s); return d ? `${d.getMonth() + 1}月${d.getDate()}日 ${DOW[d.getDay()]}` : ''; }
export function yen(n: number | string | undefined): string {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-¥' : '¥') + Math.abs(v).toLocaleString('ja-JP');
}
export function num(v: unknown): number { const n = parseFloat(String(v)); return isNaN(n) ? 0 : n; }
export function bool(v: unknown): boolean { return v === true || v === 'true' || v === 'TRUE'; }
export function parseJson<T>(v: T | string, fallback: T): T {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v !== 'string') return v as T;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

// ---- 大会 ----
export type Status = 'エントリー予定' | '準備中' | '当日待ち' | '会計待ち' | '完了' | 'キャンセル';
export const MONEY_KINDS = ['entry_fee', 'view_fee'];

export function tasksOf(tasks: Task[], contestId: string): Task[] {
  return tasks.filter((t) => t.大会ID === contestId).sort((a, b) => num(a.表示順) - num(b.表示順));
}
export function contestStatus(c: Contest, tasks: Task[], today = todayStr()): Status {
  if (c.キャンセル) return 'キャンセル';
  const past = !!c.開催日 && c.開催日 < today;
  const open = tasks.filter((t) => !t.済);
  if (past) return open.some((t) => MONEY_KINDS.includes(t.種別)) ? '会計待ち' : '完了';
  const entry = tasks.find((t) => t.種別 === 'entry');
  if (entry && !entry.済) return 'エントリー予定';
  if (open.some((t) => !t.当日)) return '準備中';
  return open.length ? '当日待ち' : '当日待ち';
}
// 一覧のピル用。エントリーは「開始〜締切」、ほかは期限。無ければ空
export function taskDateShort(t: Task): string {
  if (t.開始日 && t.期限日) return `${fmtMD(t.開始日)}〜${fmtMD(t.期限日)}`;
  if (t.開始日) return `${fmtMD(t.開始日)}〜`;
  return t.期限日 ? fmtMD(t.期限日) : '';
}
// Googleカレンダーにも入る日付か（色はバジル）。エントリー＝開始日、音源・観覧費＝期限
export function goesToCalendar(t: Task): boolean {
  return t.種別 === 'entry' || ((t.種別 === 'music' || t.種別 === 'view_fee') && !t.当日);
}
export function progress(tasks: Task[]): { done: number; total: number } {
  return { done: tasks.filter((t) => t.済).length, total: tasks.length };
}
export function nearestDeadline(tasks: Task[], today = todayStr()): Task | null {
  const open = tasks.filter((t) => !t.済 && !t.当日 && t.期限日 && t.期限日 >= today).sort((a, b) => (a.期限日 < b.期限日 ? -1 : 1));
  return open[0] || null;
}
export function roundClass(round: string): string {
  if (round === '決勝') return 'ty-final';
  if (round === '予選') return 'ty-qual';
  return 'ty-single';
}
export function roundLabel(round: string): string { return round || '単発'; }
export function taskIcon(t: Task): { icon: string; tile: string } {
  switch (t.種別) {
    case 'entry': return { icon: 'upload', tile: 't-blue' };
    case 'music': return { icon: 'music_note', tile: 't-blue' };
    case 'backup_cd': return { icon: 'album', tile: 't-violet' };
    case 'entry_fee': return { icon: t.当日 ? 'currency_yen' : 'payments', tile: t.当日 ? 't-violet' : 't-green' };
    case 'view_fee': return { icon: t.当日 ? 'currency_yen' : 'confirmation_number', tile: t.当日 ? 't-violet' : 't-green' };
    default: return { icon: 'task_alt', tile: 't-mu' };
  }
}
/** 家庭ごとの内訳。券種が1つも無ければ null（＝みんな同じ単価の従来モード） */
export function breakdownOf(t: Task): TaskBreakdown | null {
  const b = parseJson(t.内訳JSON, null as TaskBreakdown | null);
  return b && Array.isArray(b.types) && b.types.length ? b : null;
}
/** やることの家庭ごとの払い方。tate＝立て替え（台帳に載る）／self＝自分で払った（載せない）／none＝払わない（不参加） */
export type PayStatus = 'tate' | 'self' | 'none';
/** 内訳JSON に入れた払い方（無ければ null）。みんな同じ単価のときも types:[] で持つ */
export function payMapOf(t: Task): Record<string, 'self' | 'none'> | null {
  const b = parseJson(t.内訳JSON, null as TaskBreakdown | null);
  return b && b.pay && typeof b.pay === 'object' ? b.pay : null;
}
/** その家族の負担額（内訳モードのみ意味を持つ） */
export function familyAmount(t: Task, fam: string): number {
  const b = breakdownOf(t);
  if (!b) return num(t.単価);
  const q = b.qty[fam] || {};
  return b.types.reduce((s, ty) => s + num(ty.price) * num(q[ty.label]), 0);
}
/** 合計。内訳があればその合計、無ければ 単価×数量 */
export function taskAmount(t: Task): number {
  const b = breakdownOf(t);
  if (b) return Object.keys(b.qty).reduce((s, f) => s + familyAmount(t, f), 0);
  return num(t.単価) * (num(t.数量) || 1);
}
/** 一覧で出す短い金額。内訳なら合計、従来なら1人あたり。0なら空 */
export function taskPriceLabel(t: Task): string {
  const b = breakdownOf(t);
  const v = b ? taskAmount(t) : num(t.単価);
  if (v <= 0) return '';
  // 1 人分か合計かが分かるように。みんな同じで 2 人以上なら「¥3,300×3」（見直し P2-9）
  return !b && num(t.数量) > 1 ? `${yen(v)}×${num(t.数量)}` : yen(v);
}
/** 明細の説明。「¥3,000 × 3 = ¥9,000」か「家庭ごと 合計 ¥13,500」 */
export function taskAmountText(t: Task): string {
  const amt = taskAmount(t);
  if (amt <= 0) return '';
  if (breakdownOf(t)) return `家庭ごと · 合計 ${yen(amt)}`;
  return `${yen(t.単価)}${num(t.数量) > 1 ? ` × ${t.数量} = ${yen(amt)}` : ''}`;
}
export function docsOf(c: Contest) { return parseJson(c.資料JSON, [] as { label: string; url: string }[]); }

// ---- 台帳 ----
export function itemsOf(l: Ledger): LedgerItem[] { return parseJson(l.明細JSON, [] as LedgerItem[]); }
export function owedOf(l: Ledger): Record<string, number> { return parseJson(l.負担JSON, {} as Record<string, number>); }
export function computeBalance(ledger: Ledger[], fams: string[]): Balance {
  const paid: Record<string, number> = {}, owed: Record<string, number> = {};
  fams.forEach((f) => { paid[f] = 0; owed[f] = 0; });
  ledger.forEach((l) => {
    if (paid[l.支払者] !== undefined) paid[l.支払者] += num(l.合計);
    const o = owedOf(l);
    fams.forEach((f) => { owed[f] += num(o[f]); });
  });
  const net: Record<string, number> = {};
  fams.forEach((f) => { net[f] = paid[f] - owed[f]; });
  return { paid, owed, net, transfers: transfersOf(net, fams) };
}
export function transfersOf(net: Record<string, number>, fams: string[]) {
  const cr = fams.filter((f) => net[f] > 0).map((f) => ({ name: f, amt: net[f] })).sort((a, b) => b.amt - a.amt);
  const db = fams.filter((f) => net[f] < 0).map((f) => ({ name: f, amt: -net[f] })).sort((a, b) => b.amt - a.amt);
  const out: { from: string; to: string; amount: number }[] = [];
  let ci = 0, di = 0;
  while (ci < cr.length && di < db.length) {
    const amt = Math.floor(Math.min(cr[ci].amt, db[di].amt));
    if (amt > 0) out.push({ from: db[di].name, to: cr[ci].name, amount: amt });
    cr[ci].amt -= amt; db[di].amt -= amt;
    if (cr[ci].amt < 1) ci++;
    if (db[di].amt < 1) di++;
  }
  return out;
}
export function ledgerIcon(l: Ledger): { icon: string; tile: string } {
  switch (l.種別) {
    case 'car': return { icon: 'directions_car', tile: 't-teal' };
    case 'fee': return { icon: 'emoji_events', tile: 't-acc' };
    case 'settle': return { icon: 'swap_horiz', tile: 't-green' };
    case 'receipt': {
      const s = l.内容;
      if (/衣装|ハット|インナー/.test(s)) return { icon: 'checkroom', tile: 't-orange' };
      if (/チケット|観覧/.test(s)) return { icon: 'local_activity', tile: 't-blue' };
      if (/交通費|ガソリン|高速|駐車|ETC|電車|タクシー/.test(s)) return { icon: 'directions_car', tile: 't-teal' };
      return { icon: 'restaurant', tile: 't-red' };
    }
    default: return { icon: 'receipt_long', tile: 't-mu' };
  }
}

// ---- 家族の表示 ----
export const FAM_JA: Record<string, string> = { Airi: 'アイリ', Miha: 'ミハ', Rinka: 'リンカ' };
export const famJa = (f: string) => FAM_JA[f] || f;
export const famClass = (f: string) => (f === 'Airi' ? 'a' : f === 'Miha' ? 'm' : 'r');

// ---- カレンダー ----
// Googleカレンダーの colorId → 系統色。大会=金／自主練=橙（3家庭そろって出る）・茶（追加で入れた分）／レッスン・イベント=青緑／お知らせ・締切=緑／打ち上げ等=紫／無色=灰
// 追加の自主練は色を付けずに入れてある（Googleカレンダーではカレンダーの色＝茶で見える）。色なしで題名に「自主練」があるものだけ茶にし、学校・誕生日などの色なしは灰のまま
export type EvColor = 'acc' | 'orange' | 'brown' | 'teal' | 'green' | 'violet' | 'mu' | 'blue';
export function evColor(e: CalEvent): EvColor {
  if (bool(e.isContest)) return 'acc';
  if (!String(e.color || '') && /自主練/.test(String(e.title || ''))) return 'brown';
  switch (String(e.color)) {
    case '5': return 'acc';
    case '6': return 'orange';
    case '7': return 'teal';
    case '10': case '2': return 'green';
    case '3': return 'violet';
    case '9': case '1': return 'blue';
    default: return 'mu';
  }
}
export const isNotice = (e: CalEvent) => ['10', '2'].indexOf(String(e.color)) >= 0 && !bool(e.isContest);
export function evTime(e: CalEvent): string { return bool(e.isAllDay) ? '終日' : (e.startTime || ''); }
// 「13-15:30 HOUSE：Maje.」のようにタイトル先頭の時間表記は、時刻列と重複するので落とす
export function evTitle(e: CalEvent): string {
  return String(e.title || '').replace(/^\s*\d{1,2}(:\d{2})?\s*[-−–〜~]\s*\d{1,2}(:\d{2})?\s*/, '').trim() || String(e.title || '');
}

// ---- 書き込み用の補助（V2.gs と同じ計算） ----
export const r10 = (n: number) => Math.round(n / 10) * 10;
let uidSeq = 0;
export function uid(prefix: string): string {
  uidSeq++;
  return `${prefix}_${Date.now().toString(36)}_${uidSeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
export function sumItems(items: LedgerItem[]): number { return items.reduce((s, it) => s + num(it.amount), 0); }
// 明細ごとに等分・10円丸め。端数は支払者（対象に含まれなければ先頭）が持つ＝ゼロサム
export function shareItems(items: LedgerItem[], fams: string[], payer: string): Record<string, number> {
  const owed: Record<string, number> = {};
  fams.forEach((f) => { owed[f] = 0; });
  items.forEach((it) => {
    const tg = (it.targets || []).filter((t) => owed[t] !== undefined);
    if (!tg.length) return;
    const amt = Math.round(num(it.amount));
    const per = r10(amt / tg.length);
    let sum = 0;
    tg.forEach((t) => { owed[t] += per; sum += per; });
    const rest = amt - sum;
    if (rest !== 0) owed[tg.includes(payer) ? payer : tg[0]] += rest;
  });
  return owed;
}
export const KIND_LABEL: Record<string, string> = { entry: 'エントリー', music: '音源', backup_cd: '持ち物', entry_fee: 'エントリー費', view_fee: '観覧費', other: 'その他' };

// ---- 参加の確からしさ ----
// confirmed = 出ることが決まっている ／ unentered = まだエントリーしていない（予定として入れてあるだけ）
// tentative = 決勝だが進出が未定（枠を空けてあるだけ）
export type Participation = 'confirmed' | 'unentered' | 'tentative';
// 決勝は「進出が決まっていれば」これから出る大会として普通に扱う（2026-12-14 社長）。
// 決まった＝編集で「進出決定」にした、または同じシリーズの予選のどれかが予選通過。
// 進出が決まった決勝は、エントリーのやることが未済でもグレーにしない（やることの点と期限のピルには残る）。
// 以前は予選を通過して進出決定にしても、決勝のエントリーが未済だと「未エントリー」で灰色のままだった。
export function finalAdvanced(c: Contest, all: Contest[] = []): boolean {
  if (c.ラウンド !== '決勝') return false;
  if (String(c.決勝ステータス || '') === '進出決定') return true;
  const s = String(c.シリーズ名 || '').trim();
  return !!s && all.some((x) => x.ラウンド === '予選' && String(x.シリーズ名 || '').trim() === s && !x.キャンセル && parseResult(x.結果).passed);
}
export function participation(c: Contest, ts: Task[], all: Contest[] = []): Participation {
  if (c.ラウンド === '決勝') return finalAdvanced(c, all) ? 'confirmed' : 'tentative';
  const entry = ts.find((t) => t.種別 === 'entry');
  if (entry && !entry.済) return 'unentered';
  return 'confirmed';
}
export const PARTICIPATION_LABEL: Record<Participation, string> = { confirmed: '', unentered: '未エントリー', tentative: '進出待ち' };

// ---- 結果（2026-12-14 社長）----
// 「段」（出場のみ／入賞／優勝）と「予選通過したか」を別々に持つ。予選通過は必ず入賞を含む（入賞した上で決勝へ）。
// シートは今までどおり `結果` 1列。書き方：
//   出場のみ／入賞／優勝 … 段だけ
//   予選通過             … 入賞＋予選通過（以前からある値。そのまま読める）
//   優勝・予選通過       … 優勝＋予選通過（1位で通過したとき）
// 「進出」を含む古い値も予選通過として読む。
export type ResultLevel = '' | '出場のみ' | '入賞' | '優勝';
export function parseResult(s: string | undefined): { level: ResultLevel; passed: boolean } {
  const v = String(s || '');
  const passed = /通過|進出/.test(v);
  const level: ResultLevel = /優勝/.test(v) ? '優勝' : /入賞/.test(v) ? '入賞' : passed ? '入賞' : /出場のみ/.test(v) ? '出場のみ' : '';
  return { level, passed };
}
export function composeResult(level: ResultLevel, passed: boolean): string {
  if (passed) return level === '優勝' ? '優勝・予選通過' : '予選通過';
  return level;
}
// 結果を残したか（入賞・優勝・予選通過）。差がつくのは「出場のみ」との間だけ
export const hasResult = (c: Contest) => { const r = parseResult(c.結果); return r.level === '入賞' || r.level === '優勝'; };
export const isChampion = (c: Contest) => parseResult(c.結果).level === '優勝';
export const passedPrelim = (c: Contest) => parseResult(c.結果).passed;

// 日付タイルの見た目。
// これからの大会＝種別の色（単発=青／予選=紫／決勝=金）。何の大会かが知りたい時期だから。
// 終わった大会＝色を塗らず、結果の印だけ。入賞・予選通過はメダル、優勝は縁で囲んでトロフィー。
export function dtileClass(c: Contest, past: boolean): string {
  if (!past) return c.ラウンド === '決勝' ? 'dt-final' : c.ラウンド === '予選' ? 'dt-qual' : 'dt-single';
  if (isChampion(c)) return 'dt-plain dt-champ';
  return hasResult(c) ? 'dt-plain dt-medal' : 'dt-plain';
}

// 「5位／35組」。順位が主役なので先に出す
export function placement(c: Contest): { rank: string; of: string } {
  const n = Number(c.総組数) || 0;
  const detail = String(c.結果詳細 || '').trim();
  return { rank: detail || '—', of: n ? `／${n}組` : '' };
}

// ---- 精算の区切り（2026-12-10 藤本さん「精算した時点で『ここまで済み』で線を引く」） ----
// 線は日付ではなく「入力した順」（作成日時 → 同じならシートの並び）で引く。
// あとから入った前の日付の行は、本当の日付のまま「精算のあとに入った分」として次の精算に回る。
// 残高そのもの（computeBalance＝全部の行の合計）は変えない。区切りは見せ方だけ。
function createdMs(l: Ledger): number {
  const t = Date.parse(String(l.作成日時 || ''));
  return isNaN(t) ? 0 : t;
}
/** 入力した順（作成日時の古い順。同じ作成日時＝移行分などはシートの並び＝配列の順） */
export function inputOrder(ledger: Ledger[]): Ledger[] {
  return ledger.map((l, i) => ({ l, i, t: createdMs(l) })).sort((a, b) => a.t - b.t || a.i - b.i).map((x) => x.l);
}
/** その家庭の残高の動き。＋＝受け取る側へ、−＝払う側へ */
export function deltaFor(l: Ledger, fam: string): number {
  return (l.支払者 === fam ? num(l.合計) : 0) - num(owedOf(l)[fam]);
}
/** 精算の行で、その家庭が払った側か受け取った側か */
export function settleTouches(l: Ledger, fam: string): boolean {
  if (l.種別 !== 'settle') return false;
  return l.支払者 === fam || num(owedOf(l)[fam]) > 0 || itemsOf(l).some((it) => (it.targets || []).includes(fam));
}
/** 精算の相手（受け取った家庭） */
export function settleTo(l: Ledger): string {
  const o = owedOf(l);
  const k = Object.keys(o).find((f) => num(o[f]) > 0 && f !== l.支払者);
  return k || (itemsOf(l)[0]?.targets || [])[0] || '';
}
export interface BalLine { l: Ledger; delta: number; after: number; late: boolean }
export interface FamilySplit {
  fam: string;
  /** 前回の精算（その家庭が払った・受け取った精算のうち、入力がいちばん新しいもの）。無ければ null */
  settle: Ledger | null;
  /** 前回の精算の行までを入力順に足した残高（＝繰り越し） */
  carry: number;
  /** 済んだ分（前回の精算の行をふくむ、それより前に入力した行） */
  done: BalLine[];
  /** 今回の分（前回の精算のあとに入力した行）。late＝前回の精算の日付以前なのに、あとから入力した行 */
  current: BalLine[];
  /** 今の残高（carry ＋ 今回の分の合計。computeBalance の net と同じ） */
  net: number;
}
export function splitAtSettle(ledger: Ledger[], fam: string): FamilySplit {
  const seq = inputOrder(ledger);
  let cut = -1;
  seq.forEach((l, i) => { if (settleTouches(l, fam)) cut = i; });
  const settle = cut >= 0 ? seq[cut] : null;
  let run = 0, carry = 0;
  const done: BalLine[] = [], current: BalLine[] = [];
  seq.forEach((l, i) => {
    const delta = deltaFor(l, fam);
    if (Math.round(delta) !== 0 || l === settle) {
      run += delta;
      const late = i > cut && !!settle && l.種別 !== 'settle' && String(l.日付) <= String(settle.日付);
      (i <= cut ? done : current).push({ l, delta, after: run, late });
    }
    if (i === cut) carry = run;
  });
  return { fam, settle, carry, done, current, net: run };
}
/** お金の画面の台帳用：家庭ごとの前回の精算（行ID → その精算で区切られる家庭）と、精算のあとに入った前の日付の行（行ID → どの精算のあとか） */
export function settleMarks(ledger: Ledger[], fams: string[]) {
  const cuts = new Map<string, string[]>();
  const late = new Map<string, Ledger>();
  fams.forEach((f) => {
    const s = splitAtSettle(ledger, f);
    if (!s.settle) return;
    cuts.set(s.settle.ID, [...(cuts.get(s.settle.ID) || []), f]);
    s.current.forEach((x) => {
      if (!x.late) return;
      const prev = late.get(x.l.ID);
      if (!prev || String(prev.日付) < String(s.settle!.日付)) late.set(x.l.ID, s.settle!);
    });
  });
  return { cuts, late };
}

// ---- 相手ごとの貸し借り（家庭の組ごとの差し引き） ----
// a と b の組で：a が b に立て替えてもらった額 − b が a に立て替えてもらった額 − a が b に精算で払った額 ＋ b が a に精算で払った額
// ＝ a が b に払う額（マイナスなら b が a に払う）。組の差し引きを家庭ごとに足すと computeBalance の net に一致する（負担がゼロサムのとき）
export interface Pair {
  a: string; b: string;
  /** a の分を b が立て替えた合計 */ aByB: number;
  /** b の分を a が立て替えた合計 */ bByA: number;
  /** 精算で a が b に払った合計 */ aPaidB: number;
  /** 精算で b が a に払った合計 */ bPaidA: number;
  /** 3 家庭でぐるっと回る分を差し引いた額（a→b 向きで足した値。無ければ 0）。owe ＝ 上の 4 つの差し引き ＋ ring */ ring: number;
  /** a が b に払う額（＞0）。＜0 なら b が a に払う。ぐるっと回る分は差し引き済み */ owe: number;
}
export function pairwise(ledger: Ledger[], fams: string[]): Pair[] {
  const cover: Record<string, Record<string, number>> = {}, paid: Record<string, Record<string, number>> = {};
  fams.forEach((x) => { cover[x] = {}; paid[x] = {}; fams.forEach((y) => { cover[x][y] = 0; paid[x][y] = 0; }); });
  ledger.forEach((l) => {
    const p = l.支払者;
    if (!fams.includes(p)) return;
    const o = owedOf(l);
    fams.forEach((f) => {
      if (f === p) return;
      const v = num(o[f]);
      if (!v) return;
      if (l.種別 === 'settle') paid[p][f] += v; else cover[f][p] += v;
    });
  });
  const out: Pair[] = [];
  fams.forEach((a, i) => fams.slice(i + 1).forEach((b) => {
    const aByB = cover[a][b], bByA = cover[b][a], aPaidB = paid[a][b], bPaidA = paid[b][a];
    out.push({ a, b, aByB, bByA, aPaidB, bPaidA, ring: 0, owe: aByB - bByA - aPaidB + bPaidA });
  }));
  cancelRings(out, fams);
  return out;
}
/** 向きのそろった 3 本の輪（A→B→C→A）を、いちばん小さい額だけ差し引いて消す。
 *  各家庭の残高（net）は変わらない。全員の残高が 0 なら組も全部 0 になる（「まとめる」のとおり精算したあとに ¥39 が 3 本残らない。2026-12-10 見直し P1-1） */
function cancelRings(pairs: Pair[], fams: string[]) {
  const get = (x: string, y: string) => { const p = pairs.find((q) => (q.a === x && q.b === y) || (q.a === y && q.b === x))!; return { p, sign: p.a === x ? 1 : -1 }; };
  const owe = (x: string, y: string) => { const { p, sign } = get(x, y); return p.owe * sign; }; // x が y に払う額
  const sub = (x: string, y: string, m: number) => { const { p, sign } = get(x, y); p.owe -= m * sign; p.ring -= m * sign; };
  for (let guard = 0; guard < 20; guard++) {
    let done = false;
    for (const a of fams) for (const b of fams) for (const c of fams) {
      if (done || a === b || b === c || a === c) continue;
      const m = Math.min(owe(a, b), owe(b, c), owe(c, a));
      if (m > 0.5) { sub(a, b, m); sub(b, c, m); sub(c, a, m); done = true; }
    }
    if (!done) break;
  }
}
/** 消した輪の額（3 本とも同じ額）。PairCalc の 1 行に使う */
export function ringAmount(pairs: Pair[]): number {
  return pairs.reduce((m, p) => Math.max(m, Math.round(Math.abs(p.ring))), 0);
}
export type Transfer = { from: string; to: string; amount: number };
/** 相手ごと（そのまま）の送金：組ごとの差し引きをそのまま 1 本ずつ（最大 3 本） */
export function pairTransfers(pairs: Pair[]): Transfer[] {
  return pairs
    .map((p) => (p.owe >= 0 ? { from: p.a, to: p.b, amount: Math.round(p.owe) } : { from: p.b, to: p.a, amount: Math.round(-p.owe) }))
    .filter((t) => t.amount > 0)
    .sort((x, y) => y.amount - x.amount);
}
/** まとめるときの付け替え：X→M と M→Y があれば、少ない方の額を X→Y に回す。どう付け替えたかも返す */
export type Reroute = { from: string; via: string; to: string; amount: number };
export function consolidate(pt: Transfer[]): { transfers: Transfer[]; reroutes: Reroute[] } {
  let ts = pt.map((t) => ({ ...t }));
  const reroutes: Reroute[] = [];
  for (let guard = 0; guard < 20; guard++) {
    let hit: [Transfer, Transfer] | null = null;
    for (const a of ts) { for (const b of ts) { if (a !== b && a.to === b.from && a.from !== b.to) { hit = [a, b]; break; } } if (hit) break; }
    if (!hit) break;
    const [a, b] = hit;
    const m = Math.min(a.amount, b.amount);
    reroutes.push({ from: a.from, via: a.to, to: b.to, amount: m });
    a.amount -= m; b.amount -= m;
    const same = ts.find((t) => t.from === a.from && t.to === b.to);
    const back = ts.find((t) => t.from === b.to && t.to === a.from);
    if (same) same.amount += m;
    else if (back) { back.amount -= m; if (back.amount < 0) { ts.push({ from: a.from, to: b.to, amount: -back.amount }); back.amount = 0; } }
    else ts.push({ from: a.from, to: b.to, amount: m });
    ts = ts.filter((t) => t.amount > 0);
  }
  return { transfers: ts.sort((x, y) => y.amount - x.amount), reroutes };
}
/** 送金の並びに沿った家庭ごとの残高（試し用・確かめ用） */
export function netOfTransfers(ts: Transfer[], fams: string[]): Record<string, number> {
  const n: Record<string, number> = {};
  fams.forEach((f) => { n[f] = 0; });
  ts.forEach((t) => { n[t.from] -= t.amount; n[t.to] += t.amount; });
  return n;
}
/** 残高の動きの書き方：＋¥1,200／−¥3,400（マイナスは U+2212。符号の後ろで折り返さない） */
export function signedYen(n: number): string {
  const v = Math.round(n);
  if (v === 0) return '±¥0';
  return (v > 0 ? '+' : '−') + '¥' + Math.abs(v).toLocaleString('ja-JP');
}
/** 残高を言葉で：受け取る ¥1,200／払う ¥3,400／精算済み */
export function netText(n: number): string {
  const v = Math.round(n);
  if (v === 0) return '精算済み';
  return v > 0 ? `受け取る ${yen(v)}` : `払う ${yen(-v)}`;
}

// ---- まとめ方の式（お金の画面の詳細。2026-12-10 社長「詳細でまとめての精算方法が可視化されてればOK」） ----
// 相手ごとの額（pt）から、付け替え（consolidate の reroutes）を足し引きして、まとめた送金になるまでを組ごとに式で出す
export type PlanStep = { amount: number; sign: 1 | -1; why: Reroute };
export type PlanLine = { from: string; to: string; base: number; steps: PlanStep[]; result: number };
export function mergePlan(pt: Transfer[]): { lines: PlanLine[]; reroutes: Reroute[]; transfers: Transfer[] } {
  const { transfers, reroutes } = consolidate(pt);
  const key = (x: string, y: string) => [x, y].sort().join('|');
  const keys: string[] = [];
  const add = (x: string, y: string) => { const k = key(x, y); if (!keys.includes(k)) keys.push(k); };
  pt.forEach((t) => add(t.from, t.to));
  reroutes.forEach((r) => { add(r.from, r.via); add(r.via, r.to); add(r.from, r.to); });
  const signed = (list: Transfer[], from: string, to: string) =>
    list.reduce((s, t) => s + (t.from === from && t.to === to ? t.amount : t.from === to && t.to === from ? -t.amount : 0), 0);
  const lines = keys.map((k) => {
    const [x, y] = k.split('|');
    // 向き：まとめた送金があればその向き、無ければ相手ごとの向き
    const m = transfers.find((t) => key(t.from, t.to) === k) || pt.find((t) => key(t.from, t.to) === k);
    const from = m ? m.from : x, to = m ? m.to : y;
    const steps: PlanStep[] = [];
    reroutes.forEach((r) => {
      const eff: [string, string, number][] = [[r.from, r.via, -r.amount], [r.via, r.to, -r.amount], [r.from, r.to, r.amount]];
      eff.forEach(([a, b, v]) => {
        if (key(a, b) !== k) return;
        const s = (a === from ? 1 : -1) * Math.sign(v);
        steps.push({ amount: Math.abs(v), sign: s as 1 | -1, why: r });
      });
    });
    return { from, to, base: signed(pt, from, to), steps, result: signed(transfers, from, to) };
  });
  return { lines, reroutes, transfers };
}
