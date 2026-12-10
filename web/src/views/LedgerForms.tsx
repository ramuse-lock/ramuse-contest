// 台帳の入力：選択 → レシート／車／受け取り・支払い。＋ 明細の確認と削除
import { useState, useEffect, useRef } from 'preact/hooks';
import { families, today, contests, ledger, tasks, settings, saveLedger, deleteLedger, saveSetting } from '../store';
import { famJa, num, yen, uid, shareItems, sumItems, fmtMD, fmtDow, itemsOf, owedOf, daysUntil, parseJson, transfersOf, computeBalance, netText } from '../model';
import type { Ledger, LedgerItem, Task } from '../types';
import { Sheet, Field, Seg, Icon, Glass, WhoPicker, OnePicker, Pill, Avatar, BusyLabel, Split } from '../ui';
import { openModal, replaceModal, closeModal, lastPayer, rememberPayer } from '../modal';

function nearContests() {
  return contests.value
    .filter((c) => c.開催日 && Math.abs(daysUntil(c.開催日, today.value)) <= 120 && !c.キャンセル)
    .sort((a, b) => Math.abs(daysUntil(a.開催日, today.value)) - Math.abs(daysUntil(b.開催日, today.value)));
}

export function LedgerChooser({ contestId }: { contestId?: string }) {
  return (
    <Sheet title="なにを記録する？" onClose={closeModal} left={<span class="cancel" />} right={<button class="cancel right" onClick={closeModal}>閉じる</button>}>
      <Glass className="list">
        <button class="row" style="padding:14px 0" onClick={() => (replaceModal({ type: 'receipt', contestId }))}><span class="tile t-red"><Icon name="receipt_long" /></span><div class="t">レシート<small>ご飯・チケット・衣装、合計だけの交通費も。1行ずつ誰の分か決める</small></div><Icon name="chevron_right" style="color:var(--mu2)" /></button>
        <button class="row" style="padding:14px 0" onClick={() => (replaceModal({ type: 'car', contestId }))}><span class="tile t-teal"><Icon name="directions_car" /></span><div class="t">車代<small>距離と燃費を入れるだけ。高速・駐車場も。2台でも1回で記録</small></div><Icon name="chevron_right" style="color:var(--mu2)" /></button>
        <button class="row" style="padding:14px 0" onClick={() => (replaceModal({ type: 'settle', suggest: transfersOf(computeBalance(ledger.value, families.value).net, families.value) }))}><span class="tile t-green"><Icon name="swap_horiz" /></span><div class="t">精算を記録する<small class="wrap">現金やPayPayで払った・受け取ったとき</small></div><Icon name="chevron_right" style="color:var(--mu2)" /></button>
      </Glass>
    </Sheet>
  );
}

// ---- レシート ----
// 種類でアイコンが決まる（大会に紐づけても変わらない）。食事・買い物＝内容の言葉から（衣装・チケット・ご飯）、
// 交通費＝車（各家庭がガソリン・高速・駐車場を込み込みで出した合計を1行で入れるとき）、その他＝レシート
type ReceiptKind = 'receipt' | 'car' | 'other';
const RECEIPT_KINDS: { v: ReceiptKind; label: string }[] = [{ v: 'receipt', label: '食事・買い物' }, { v: 'car', label: '交通費' }, { v: 'other', label: 'その他' }];
type Line = { amount: string; label: string; targets: string[] };
export function ReceiptForm({ contestId: initContest, kind: initKind, edit }: { contestId?: string; kind?: ReceiptKind; edit?: Ledger }) {
  const fams = families.value;
  // 直すとき：その行の中身で開く。種別が「大会の費用（fee）」の行は種類を変えずに保存する
  const editKind: ReceiptKind | null = edit ? (edit.種別 === 'car' || edit.種別 === 'other' ? edit.種別 : 'receipt') : null;
  const keepFee = edit?.種別 === 'fee';
  const [kind, setKind] = useState<ReceiptKind>(editKind || initKind || 'receipt');
  const isCar = kind === 'car';
  const initC = initContest ? contests.value.find((x) => x.ID === initContest) : null;
  const [date, setDate] = useState(edit?.日付 || initC?.開催日 || today.value);
  const [title, setTitle] = useState(edit ? edit.内容 : initC?.コンテスト名 || '');
  const [payer, setPayer] = useState(edit?.支払者 || lastPayer('Rinka'));
  const [contestId, setContestId] = useState(edit ? edit.大会ID || '' : initContest || '');
  // 交通費はみんなで割ることがほとんどなので、最初から全員を選んでおく
  const [lines, setLines] = useState<Line[]>(edit
    ? itemsOf(edit).map((it) => ({ amount: String(it.amount), label: it.label || '', targets: (it.targets || []).slice() }))
    : [{ amount: '', label: '', targets: initKind === 'car' ? fams : [] }]);
  const [busy, setBusy] = useState(false);
  const items: LedgerItem[] = lines.filter((l) => num(l.amount) > 0 && l.targets.length).map((l) => ({ label: l.label || (isCar ? '交通費' : 'その他'), amount: Math.round(num(l.amount)), targets: l.targets }));
  const total = sumItems(items);
  const owed = shareItems(items, fams, payer);
  const canSave = items.length > 0 && (title.trim().length > 0 || isCar);
  const upd = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  function pickKind(k: ReceiptKind) {
    setKind(k);
    if (k === 'car') setLines(lines.map((l) => (l.targets.length ? l : { ...l, targets: fams })));
  }

  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    try {
      rememberPayer(payer);
      // 直すときは同じ ID・同じ作成日時で上書き（精算の区切りが動かない）。車JSON は元の値を残す（種類を変えたときだけ付け替える）
      const carJson = edit && (edit.種別 === 'car') === isCar && !keepFee ? edit.車JSON : isCar ? { 入力: '合計' } : '';
      await saveLedger({ ID: edit?.ID || uid('l'), 日付: date, 内容: title.trim() || '交通費', 種別: keepFee ? 'fee' : kind, 合計: total, 支払者: payer, 大会ID: contestId, 明細JSON: items, 負担JSON: owed, 車JSON: keepFee ? (edit?.車JSON ?? '') : carJson, メモ: edit?.メモ || '', 作成日時: edit?.作成日時 || '' });
      closeModal();
    } catch { /* */ } finally { setBusy(false); }
  }
  return (
    <Sheet title={edit ? `${isCar ? '交通費' : 'レシート'}を直す` : isCar ? '交通費' : 'レシート'} onClose={closeModal} footer={<button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={!canSave || busy} onClick={save}><BusyLabel busy={busy}><Icon name="check" />{edit ? '保存して書き直す' : '保存する'} {total ? yen(total) : ''}</BusyLabel></button>}>
      <Glass className="fgrp">
        {keepFee ? <Field label="種類"><span class="unit">大会の費用</span></Field> : <Field label="種類"><Seg small options={RECEIPT_KINDS} value={kind} onChange={pickKind} /></Field>}
        <Field label="払った人"><OnePicker fams={fams} value={payer} onChange={setPayer} /><span class="unit">{famJa(payer)}の財布から</span></Field>
        <Field label="日付"><input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
        <Field label="内容"><input value={title} placeholder={isCar ? '交通費' : 'ROOKIES 昼ごはん'} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></Field>
        <Field label="大会"><ContestSelect value={contestId} onChange={(id) => { setContestId(id); const c = contests.value.find((x) => x.ID === id); if (c && !title && !isCar) setTitle(c.コンテスト名); }} /></Field>
      </Glass>
      <div class="sec"><div class="sec-hd"><span class="kicker">明細 · {items.length}行</span><span class="kicker" style="text-transform:none;letter-spacing:0">金額 → 誰の分をタップ</span></div>
        <Glass className="fgrp">
          {lines.map((l, i) => (
            <div class="rline">
              <span class="yen">¥</span><input class="amt" type="number" inputMode="numeric" placeholder="0" value={l.amount} onInput={(e) => upd(i, { amount: (e.target as HTMLInputElement).value })} />
              <input class="nm" placeholder={isCar ? 'ガソリン・高速・駐車場 込み' : 'オムライス'} value={l.label} onInput={(e) => upd(i, { label: (e.target as HTMLInputElement).value })} />
              <WhoPicker small fams={fams} value={l.targets} onChange={(v) => upd(i, { targets: v })} />
              {lines.length > 1 && <button class="del" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="行を削除"><Icon name="close" /></button>}
            </div>
          ))}
          <button class="row" style="justify-content:center;color:var(--acc-ink);font-weight:600;font-size:13px" onClick={() => setLines([...lines, { amount: '', label: '', targets: [] }])}><Icon name="add" />行を追加</button>
          <div class="rtotal"><span class="kicker">合計</span><span class="big">{yen(total)}</span></div>
          <Split fams={fams} values={owed} note={(f) => (f === payer ? '（払った）' : '')} />
        </Glass>
        {isCar && <div class="hint"><Icon name="info" /><span>車を出した家庭が、ガソリン・高速・駐車場を込み込みで出した合計を1行で。2台なら、払った家庭ごとに1回ずつ記録します</span></div>}
      </div>
    </Sheet>
  );
}

function ContestSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  // 直すときは、近くない大会（120 日より前）に紐づいた行もあるので、今の値の大会は必ず選べるようにする
  const near = nearContests();
  const cur = value && !near.some((c) => c.ID === value) ? contests.value.find((c) => c.ID === value) : undefined;
  const list = cur ? [cur, ...near] : near;
  return (
    <select value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
      <option value="">大会なし</option>
      {list.map((c) => <option value={c.ID}>{fmtMD(c.開催日)} {c.コンテスト名}</option>)}
    </select>
  );
}

// ---- 車 ----
// 車も行き先も登録しない。会場も出発地（各家）も毎回ちがうので、その場で「片道の距離・燃費・燃料・高速・駐車場」を入れる。
// 燃費と燃料だけは、その家族が前回入れた値を初期値にする（台帳の車の行から拾う）。
// 2台で行ったら「もう1台」で同じ記録にまとめ、2台分の合計を「割る人」で等分する。台帳には車1台につき1行（払う人＝運転者が違うため）
type Fuel = 'レギュラー' | 'ハイオク';
const FUELS: Fuel[] = ['レギュラー', 'ハイオク'];
const FUEL_KEY: Record<Fuel, string> = { レギュラー: 'ガソリン単価', ハイオク: 'ハイオク単価' };
type Legs = 'rt' | 'go' | 'back';
const LEGS: { v: Legs; label: string }[] = [{ v: 'rt', label: '往復' }, { v: 'go', label: '行きだけ' }, { v: 'back', label: '帰りだけ' }];
const legsLabel = (v: Legs) => LEGS.find((x) => x.v === v)?.label || '';
// 払った人：ガソリン・高速・駐車場ごとに運転者と別の家庭にできる（例：リンカの車で、高速代だけアイリの ETC）。'' ＝ 運転者
type PayKey = 'gas' | 'toll' | 'park';
const PAY_LABEL: Record<PayKey, string> = { gas: 'ガソリン', toll: '高速', park: '駐車場' };
type CarLine = {
  key: number; driver: string; oneway: string; legs: Legs; fe: string; fuel: Fuel;
  goToll: boolean; goFare: string; backToll: boolean; backFare: string; parking: boolean; parkFare: string;
  pay: Record<PayKey, string>; split: boolean;
};
let carSeq = 0;

function lastCarOf(fam: string): { fe: string; fuel: Fuel } {
  const rows = ledger.value.filter((l) => l.種別 === 'car').sort((a, b) => (a.日付 > b.日付 ? -1 : a.日付 < b.日付 ? 1 : 0));
  for (const l of rows) {
    const j = parseJson(l.車JSON, {} as Record<string, unknown>);
    if (String(j.運転者 || l.支払者) !== fam || !(num(j.燃費) > 0)) continue;
    return { fe: String(j.燃費), fuel: j.燃料 === 'ハイオク' ? 'ハイオク' : 'レギュラー' };
  }
  return { fe: '', fuel: 'レギュラー' };
}
function newLine(driver: string): CarLine {
  const last = lastCarOf(driver);
  return { key: ++carSeq, driver, oneway: '', legs: 'rt', fe: last.fe, fuel: last.fuel, goToll: true, goFare: '', backToll: true, backFare: '', parking: false, parkFare: '', pay: { gas: '', toll: '', park: '' }, split: false };
}
const carJ = (l: Ledger) => parseJson(l.車JSON, {} as Record<string, unknown>);
/** 同じ車代の記録（同じ 同行ID）の行。同行ID が無ければその行だけ */
export function tripRows(l: Ledger): Ledger[] {
  const id = String(carJ(l).同行ID || '');
  if (!id) return [l];
  return ledger.value.filter((x) => x.種別 === 'car' && String(carJ(x).同行ID || '') === id);
}
// 車の番号（同じ記録の何台目か）。古い行（車番なし）は運転者で分ける
const carNoOf = (l: Ledger, rows: Ledger[]) => {
  const j = carJ(l);
  if (j.車番 !== undefined && j.車番 !== '') return num(j.車番);
  const drivers = [...new Set(rows.map((x) => String(carJ(x).運転者 || x.支払者)))];
  return drivers.indexOf(String(j.運転者 || l.支払者));
};
// 直すとき：台帳の行から入力の形に戻す
function linesFromTrip(rows: Ledger[]): { lines: CarLine[]; title: string; targets: string[]; price: Partial<Record<Fuel, string>> } {
  const byCar = new Map<number, Ledger[]>();
  rows.forEach((l) => { const n = carNoOf(l, rows); byCar.set(n, [...(byCar.get(n) || []), l]); });
  const price: Partial<Record<Fuel, string>> = {};
  let title = '';
  const lines = [...byCar.keys()].sort((a, b) => a - b).map((n) => {
    const rs = byCar.get(n)!;
    const j = carJ(rs.find((r) => r.支払者 === String(carJ(r).運転者 || r.支払者)) || rs[0]);
    const driver = String(j.運転者 || rs[0].支払者);
    const legsLbl = String(j.行程 || (j.往復 === false ? '行きだけ' : '往復'));
    const legs: Legs = (LEGS.find((x) => x.label === legsLbl)?.v) || 'rt';
    const fuel: Fuel = j.燃料 === 'ハイオク' ? 'ハイオク' : 'レギュラー';
    if (num(j.単価) > 0 && !price[fuel]) price[fuel] = String(j.単価);
    const oneway = num(j.片道) || (num(j.距離) ? num(j.距離) / (legs === 'rt' ? 2 : 1) : 0);
    const pm = (j.払った人 || {}) as Record<string, string>;
    const pay = { gas: pm.ガソリン && pm.ガソリン !== driver ? pm.ガソリン : '', toll: pm.高速 && pm.高速 !== driver ? pm.高速 : '', park: pm.駐車場 && pm.駐車場 !== driver ? pm.駐車場 : '' };
    if (!title) {
      const own = rs.find((r) => r.支払者 === driver) || rs[0];
      const m = String(own.内容).match(/^(.*) 車(?:$|（| )/);
      title = m ? m[1] : '';
    }
    return {
      key: ++carSeq, driver, oneway: oneway ? String(oneway) : '', legs, fe: num(j.燃費) ? String(j.燃費) : '', fuel,
      goToll: j.行き !== '下道', goFare: num(j.行き高速) ? String(j.行き高速) : '', backToll: j.帰り !== '下道', backFare: num(j.帰り高速) ? String(j.帰り高速) : '',
      parking: num(j.駐車場) > 0, parkFare: num(j.駐車場) ? String(j.駐車場) : '', pay, split: !!(pay.gas || pay.toll || pay.park),
    } as CarLine;
  });
  const t0 = rows.flatMap((r) => itemsOf(r))[0];
  return { lines, title, targets: t0 ? t0.targets.slice() : [], price };
}

export function CarForm({ contestId: initContest, edit }: { contestId?: string; edit?: Ledger }) {
  const fams = families.value;
  const orig = edit ? tripRows(edit) : [];
  const init = edit ? linesFromTrip(orig) : null;
  const initC = initContest ? contests.value.find((x) => x.ID === initContest) : null;
  const [contestId, setContestId] = useState(edit ? edit.大会ID || '' : initContest || '');
  const [date, setDate] = useState(edit?.日付 || initC?.開催日 || today.value);
  const [title, setTitle] = useState(init ? init.title : initC?.コンテスト名 || '');
  const [lines, setLines] = useState<CarLine[]>(() => init && init.lines.length ? init.lines : [newLine(lastPayer('Rinka'))]);
  const [targets, setTargets] = useState<string[]>(init && init.targets.length ? init.targets : fams);
  const [price, setPrice] = useState<Record<Fuel, string>>({ レギュラー: init?.price.レギュラー || String(settings.value['ガソリン単価'] || 165), ハイオク: init?.price.ハイオク || String(settings.value['ハイオク単価'] || '') });
  const [busy, setBusy] = useState(false);

  const upd = (k: number, p: Partial<CarLine>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const setDriver = (k: number, f: string) => { const last = lastCarOf(f); upd(k, { driver: f, fe: last.fe || lines.find((l) => l.key === k)?.fe || '', fuel: last.fe ? last.fuel : lines.find((l) => l.key === k)?.fuel }); };
  const nextDriver = () => fams.find((f) => !lines.some((l) => l.driver === f)) || fams[0];
  const inp = (e: Event) => (e.target as HTMLInputElement).value;
  const payerOf = (l: CarLine, k: PayKey) => (l.split && l.pay[k]) || l.driver;

  const calc = lines.map((l, carNo) => {
    const dist = num(l.oneway) * (l.legs === 'rt' ? 2 : 1);
    const unit = num(price[l.fuel]);
    const fe = num(l.fe);
    const gas = dist > 0 && fe > 0 && unit > 0 ? Math.floor(unit * dist / fe) : 0;
    const go = l.legs !== 'back' && l.goToll ? Math.round(num(l.goFare)) : 0;
    const back = l.legs !== 'go' && l.backToll ? Math.round(num(l.backFare)) : 0;
    const park = l.parking ? Math.round(num(l.parkFare)) : 0;
    const all: { k: PayKey; item: LedgerItem }[] = [];
    if (gas > 0) all.push({ k: 'gas', item: { label: 'ガソリン', amount: gas, targets } });
    if (go + back > 0) all.push({ k: 'toll', item: { label: go && back ? '高速（往復）' : go ? '高速（行きのみ）' : '高速（帰りのみ）', amount: go + back, targets } });
    if (park > 0) all.push({ k: 'park', item: { label: '駐車場', amount: park, targets } });
    // 払った人ごとに台帳の行を分ける（運転者の分を先に）
    const payers = [...new Set([l.driver, ...all.map((x) => payerOf(l, x.k))])];
    const parts = payers.map((p) => {
      const mine = all.filter((x) => payerOf(l, x.k) === p);
      return { payer: p, keys: mine.map((x) => x.k), items: mine.map((x) => x.item), total: sumItems(mine.map((x) => x.item)) };
    }).filter((x) => x.total > 0);
    return { l, carNo, dist, unit, fe, gas, go, back, park, parts, total: all.reduce((s, x) => s + x.item.amount, 0) };
  });
  const cars = calc.filter((c) => c.total > 0);
  const rowsOut = cars.flatMap((c) => c.parts.map((p) => ({ c, p })));
  const total = cars.reduce((s, c) => s + c.total, 0);
  const per = targets.length ? Math.round(total / targets.length / 10) * 10 : 0;
  const fuelsUsed = FUELS.filter((f) => lines.some((l) => l.fuel === f));
  const canSave = rowsOut.length > 0 && targets.length > 0;

  function pickContest(id: string) {
    setContestId(id);
    const c = contests.value.find((x) => x.ID === id);
    if (!c) return;
    setDate(c.開催日);
    const prev = contests.value.find((x) => x.ID === contestId);
    if (!title.trim() || (prev && title === prev.コンテスト名)) setTitle(c.コンテスト名);
  }
  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    try {
      for (const f of fuelsUsed) {
        const v = num(price[f]);
        if (v > 0 && String(settings.value[FUEL_KEY[f]] ?? '') !== String(v)) await saveSetting(FUEL_KEY[f], v);
      }
      const base = title.trim() ? `${title.trim()} 車` : '車';
      const trip = (edit && String(carJ(edit).同行ID || '')) || uid('trip');
      // 直すとき：同じ車・同じ払った人の行は同じ ID と作成日時で上書き。新しくできた行も元の作成日時に合わせる（精算の区切りが動かない）
      const oldByKey = new Map<string, Ledger>();
      orig.forEach((r) => oldByKey.set(`${carNoOf(r, orig)}:${String(carJ(r).支払 || r.支払者)}`, r));
      const firstAt = orig.map((r) => r.作成日時).filter(Boolean).sort()[0] || '';
      const used = new Set<string>();
      rememberPayer(cars[0].l.driver);
      for (const [n, c] of cars.entries()) {
        for (const p of c.parts) {
          const key = `${n}:${p.payer}`;
          const old = oldByKey.get(key);
          if (old) used.add(old.ID);
          const own = p.payer === c.l.driver;
          const naiyo = rowsOut.length === 1 ? base
            : own ? `${base}（${famJa(c.l.driver)}）`
            : `${base} ${p.keys.map((k) => PAY_LABEL[k]).join('・')}（${famJa(p.payer)}が払った・${famJa(c.l.driver)}の車）`;
          await saveLedger({
            ID: old?.ID || uid('l'), 日付: date, 内容: naiyo, 種別: 'car', 合計: p.total, 支払者: p.payer, 大会ID: contestId,
            明細JSON: p.items, 負担JSON: shareItems(p.items, fams, p.payer),
            車JSON: {
              運転者: c.l.driver, 往復: c.l.legs === 'rt', 行程: legsLabel(c.l.legs), 片道: num(c.l.oneway), 距離: c.dist, 燃費: c.fe, 燃料: c.l.fuel, 単価: c.unit, 駐車場: c.park,
              行き高速: c.go, 帰り高速: c.back, 行き: c.l.legs === 'back' ? '—' : (c.l.goToll ? '高速' : '下道'), 帰り: c.l.legs === 'go' ? '—' : (c.l.backToll ? '高速' : '下道'), 同行ID: trip, 台数: cars.length,
              車番: n, 支払: p.payer, 払った人: { ガソリン: payerOf(c.l, 'gas'), 高速: payerOf(c.l, 'toll'), 駐車場: payerOf(c.l, 'park') },
            },
            メモ: old?.メモ || '', 作成日時: old?.作成日時 || firstAt,
          });
        }
      }
      // 直した結果いらなくなった行（払った人を戻した・車を外した）は消す
      for (const r of orig) if (!used.has(r.ID)) await deleteLedger(r.ID);
      closeModal();
    } catch { /* */ } finally { setBusy(false); }
  }
  const payField = (c: typeof calc[number]) => {
    const l = c.l;
    const keys: PayKey[] = (['gas', 'toll', 'park'] as PayKey[]).filter((k) => k === 'gas' || (k === 'toll' ? (l.goToll && l.legs !== 'back') || (l.backToll && l.legs !== 'go') : l.parking));
    if (!l.split) {
      return (
        <Field label="払った人">
          <span class="unit" style="flex:1">全部 {famJa(l.driver)}（運転者）</span>
          <button type="button" class="btn" onClick={() => upd(l.key, { split: true })}>分ける</button>
        </Field>
      );
    }
    return (
      <>
        <Field label="払った人"><span class="unit">それぞれ選ぶ</span></Field>
        {keys.map((k) => (
          <Field label={`${PAY_LABEL[k]}代`}>
            <OnePicker small fams={fams} value={payerOf(l, k)} onChange={(f) => upd(l.key, { pay: { ...l.pay, [k]: f === l.driver ? '' : f } })} />
          </Field>
        ))}
        <Field label=""><button type="button" class="btn" onClick={() => upd(l.key, { split: false, pay: { gas: '', toll: '', park: '' } })}>全部、運転者が払ったことにする</button></Field>
      </>
    );
  };
  return (
    <Sheet title={edit ? '車代を直す' : '車代'} onClose={closeModal} footer={<button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={!canSave || busy} onClick={save}><BusyLabel busy={busy}><Icon name="check" />{edit ? '保存して書き直す' : `${rowsOut.length || 1}行を記録`} {total ? yen(total) : ''}</BusyLabel></button>}>
      {!edit && (
        <Glass className="list" style="margin-bottom:10px">
          <button class="row" onClick={() => replaceModal({ type: 'receipt', contestId: contestId || undefined, kind: 'car' })}>
            <span class="tile t-teal"><Icon name="receipt_long" /></span>
            <div class="t">合計だけ分かっているとき<small>ガソリン・高速・駐車場 込みの金額を1行で入れる</small></div>
            <Icon name="chevron_right" style="color:var(--mu2)" />
          </button>
        </Glass>
      )}
      <Glass className="fgrp">
        <Field label="大会"><ContestSelect value={contestId} onChange={pickContest} /></Field>
        <Field label="日付"><input type="date" value={date} onInput={(e) => setDate(inp(e))} /></Field>
        <Field label="内容"><input value={title} placeholder="大会名・送迎 など" onInput={(e) => setTitle(inp(e))} /></Field>
      </Glass>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">車 · {lines.length}台</span><span class="kicker" style="text-transform:none;letter-spacing:0">ふだんは運転者が全部払う</span></div>
        {calc.map((c) => (
          <Glass className="fgrp carcard" key={c.l.key}>
            <Field label="運転者">
              <OnePicker fams={fams} value={c.l.driver} onChange={(f) => setDriver(c.l.key, f)} />
              {lines.length > 1 && <button class="del" aria-label="この車を外す" onClick={() => setLines(lines.filter((x) => x.key !== c.l.key))}><Icon name="close" /></button>}
            </Field>
            <Field label="距離">
              <input class="amt-in s" type="number" inputMode="decimal" placeholder="km" value={c.l.oneway} onInput={(e) => upd(c.l.key, { oneway: inp(e) })} />
              <span class="unit">km 片道</span>
            </Field>
            <Field label="燃費">
              <input class="amt-in s" type="number" inputMode="decimal" placeholder="km/L" value={c.l.fe} onInput={(e) => upd(c.l.key, { fe: inp(e) })} />
              <span class="unit">km/L</span>
            </Field>
            <Field label="燃料">
              <Seg small options={FUELS.map((f) => ({ v: f, label: f }))} value={c.l.fuel} onChange={(v) => upd(c.l.key, { fuel: v })} />
              <span class="unit">{c.unit > 0 ? `${yen(c.unit)}/L` : '単価は下で'}</span>
            </Field>
            <Field label="駐車場">
              <Seg small options={[{ v: 'no', label: 'なし' }, { v: 'yes', label: 'あり' }]} value={c.l.parking ? 'yes' : 'no'} onChange={(v) => upd(c.l.key, { parking: v === 'yes' })} />
              {c.l.parking && <><span class="yen">¥</span><input class="amt-in" type="number" inputMode="numeric" placeholder="0" value={c.l.parkFare} onInput={(e) => upd(c.l.key, { parkFare: inp(e) })} /></>}
            </Field>
            <Field label="行程">
              <Seg small options={LEGS} value={c.l.legs} onChange={(v) => upd(c.l.key, { legs: v })} />
            </Field>
            {c.l.legs !== 'back' && (
              <Field label="行き">
                <Seg small options={[{ v: 'toll', label: '高速' }, { v: 'free', label: '下道' }]} value={c.l.goToll ? 'toll' : 'free'} onChange={(v) => upd(c.l.key, { goToll: v === 'toll' })} />
                {c.l.goToll && <><span class="yen">¥</span><input class="amt-in" type="number" inputMode="numeric" placeholder="0" value={c.l.goFare} onInput={(e) => upd(c.l.key, { goFare: inp(e) })} /></>}
              </Field>
            )}
            {c.l.legs !== 'go' && (
              <Field label="帰り">
                <Seg small options={[{ v: 'toll', label: '高速' }, { v: 'free', label: '下道' }]} value={c.l.backToll ? 'toll' : 'free'} onChange={(v) => upd(c.l.key, { backToll: v === 'toll' })} />
                {c.l.backToll && <><span class="yen">¥</span><input class="amt-in" type="number" inputMode="numeric" placeholder="0" value={c.l.backFare} onInput={(e) => upd(c.l.key, { backFare: inp(e) })} /></>}
              </Field>
            )}
            {payField(c)}
            <div class="carsub">
              <span>{c.dist > 0 ? `${c.dist} km${c.l.legs === 'rt' ? '' : `（${legsLabel(c.l.legs)}）`} · ` : ''}ガソリン {yen(c.gas)}{c.go + c.back > 0 ? ` · 高速 ${yen(c.go + c.back)}` : ''}{c.park > 0 ? ` · 駐車場 ${yen(c.park)}` : ''}</span>
              <span><b>{yen(c.total)}</b>{c.total > 0
                ? <span class="pay"> {c.parts.map((p) => `${famJa(p.payer)}が${c.parts.length > 1 ? ` ${yen(p.total)} ` : ''}払う`).join('・')}</span>
                : <span> 記録には入りません</span>}</span>
            </div>
          </Glass>
        ))}
        <button class="addcar" onClick={() => setLines([...lines, newLine(nextDriver())])}><Icon name="add" />もう1台</button>
      </div>

      <Glass className="fgrp" style="margin-top:6px">
        <Field label="割る人"><WhoPicker fams={fams} value={targets} onChange={setTargets} /><span class="unit">{targets.length}家庭で等分</span></Field>
      </Glass>
      <div class="hint"><Icon name="info" /><span>{lines.length > 1 ? `${lines.length}台分をまとめて、` : ''}選んだ家庭で等分します。車ごとに乗った人だけで割りたいときは、1台ずつ記録してください</span></div>

      <Glass className="calc" style="margin-top:10px">
        <div class="kicker" style="margin-bottom:4px">計算</div>
        {fuelsUsed.map((f) => (
          <div class="crow"><span class="lb"><Icon name="local_gas_station" style="font-size:16px" />{f} <small>1Lあたり</small></span><span class="v"><span class="yen">¥</span><input class="amt-in" style="width:70px;padding:3px 8px" type="number" inputMode="numeric" placeholder="0" value={price[f]} onInput={(e) => setPrice({ ...price, [f]: inp(e) })} /></span></div>
        ))}
        {rowsOut.length > 1 && rowsOut.map(({ c, p }) => (
          <div class="crow"><span class="lb"><Avatar fam={p.payer} small on />{famJa(p.payer)}が払った <small>{famJa(c.l.driver)}の車・{p.keys.map((k) => PAY_LABEL[k]).join('・')}</small></span><span class="v">{yen(p.total)}</span></div>
        ))}
        <div class="crow tot"><span class="lb" style="color:var(--ink);font-weight:600">合計 <small>{targets.length && total ? `1家庭 約 ${yen(per)}` : ''}</small></span><span class="v">{yen(total)}</span></div>
        {rowsOut.length > 0 && <div class="hint" style="margin:6px 0 0"><Icon name="receipt_long" /><span>支払いの記録に{rowsOut.length}行：{rowsOut.map(({ p }) => `${famJa(p.payer)}（${p.keys.map((k) => PAY_LABEL[k]).join('・')}）${yen(p.total)}`).join('／')}</span></div>}
      </Glass>
    </Sheet>
  );
}

// ---- 精算を記録する ----
// 「誰が誰に払った」を 1 行で残す。この記録が、払った家庭と受け取った家庭の「区切り」になる
// （この記録より前に入力した 2 家庭の分が「精算済み」。model.ts の splitAtSettle）。押す前に文で確かめる
export function SettleForm({ from: f0, to: t0, amount: a0, suggest = [] }: { from?: string; to?: string; amount?: number; suggest?: { from: string; to: string; amount: number }[] }) {
  const fams = families.value;
  const first = suggest[0];
  const [from, setFrom] = useState(f0 || first?.from || fams.find((f) => f !== 'Rinka') || fams[0]);
  const [to, setTo] = useState(t0 || first?.to || 'Rinka');
  const [amount, setAmount] = useState(a0 ? String(a0) : first ? String(first.amount) : '');
  const [date, setDate] = useState(today.value);
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // 「確かめる」を押したら確かめの文まで送り、2 回目のボタンは少し待ってから押せる（読まずに 2 回押して記録しないように。見直し P2-5）
  const [armed, setArmed] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!confirming) { setArmed(false); return; }
    confirmRef.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' });
    const id = window.setTimeout(() => setArmed(true), 600);
    return () => window.clearTimeout(id);
  }, [confirming]);
  const amt = Math.round(num(amount));
  const canSave = amt > 0 && from !== to;
  // 記録したあとの 2 家庭の残高（全体）。候補はまとめた送金なので、組ではなく家庭の残高で言う
  const net = computeBalance(ledger.value, fams).net;
  const fromAfter = (net[from] || 0) + amt, toAfter = (net[to] || 0) - amt;
  const pick = (t: { from: string; to: string; amount: number }) => { setFrom(t.from); setTo(t.to); setAmount(String(t.amount)); setConfirming(false); };
  async function save() {
    if (!canSave || busy) return;
    if (!confirming) { setConfirming(true); return; }
    if (!armed) return;
    setBusy(true);
    try {
      await saveLedger({ ID: uid('l'), 日付: date, 内容: `精算 ${famJa(from)} → ${famJa(to)}`, 種別: 'settle', 合計: amt, 支払者: from, 大会ID: '', 明細JSON: [{ label: '精算', amount: amt, targets: [to] }], 負担JSON: {}, 車JSON: '', メモ: memo, 作成日時: '' });
      closeModal();
    } catch { /* */ } finally { setBusy(false); }
  }
  const sentence = `${famJa(from)}が${famJa(to)}に ${yen(amt)} 払った、として記録します。`;
  return (
    <Sheet title="精算を記録する" onClose={closeModal} footer={
      <button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={!canSave || busy || (confirming && !armed)} onClick={save}>
        <BusyLabel busy={busy}><Icon name="check" />{confirming ? 'この内容で記録する' : '確かめる'}</BusyLabel>
      </button>}>
      {suggest.length > 0 && (
        <Glass className="list" style="margin-bottom:10px">
          <div class="kicker" style="padding:10px 0 2px">いまの残り（押すと下に入ります）</div>
          {suggest.map((t) => {
            const on = t.from === from && t.to === to && String(t.amount) === amount;
            return (
              <button class="row" aria-pressed={on} onClick={() => pick(t)}>
                <Avatar fam={t.from} small on={on} />
                <div class="t">{famJa(t.from)} → {famJa(t.to)}</div>
                <div class="v">{yen(t.amount)}</div>
                <Icon name={on ? 'check_circle' : 'radio_button_unchecked'} style={`color:${on ? 'var(--green)' : 'var(--mu2)'}`} />
              </button>
            );
          })}
        </Glass>
      )}
      <Glass className="fgrp">
        <Field label="払った人"><OnePicker fams={fams} value={from} onChange={(v) => { setFrom(v); setConfirming(false); }} /></Field>
        <Field label="もらった人"><OnePicker fams={fams} value={to} onChange={(v) => { setTo(v); setConfirming(false); }} /></Field>
        <Field label="金額"><span class="yen">¥</span><input class="n" type="number" inputMode="numeric" value={amount} placeholder="0" onInput={(e) => { setAmount((e.target as HTMLInputElement).value); setConfirming(false); }} /></Field>
        <Field label="日付"><input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
        <Field label="メモ"><input value={memo} placeholder="PayPay など" onInput={(e) => setMemo((e.target as HTMLInputElement).value)} /></Field>
      </Glass>
      {canSave && (
        <div ref={confirmRef} class={`confirm${confirming ? ' on' : ''}`} role={confirming ? 'alert' : undefined}>
          <b>{sentence}</b>
          <span>この記録より前に入力した{famJa(from)}と{famJa(to)}の分が「精算済み」になります。あとから前の日付の分を入れても、次の精算に回ります。</span>
          <span>記録したあと：{famJa(from)} {netText(fromAfter)}・{famJa(to)} {netText(toAfter)}</span>
        </div>
      )}
      {from === to && <div class="hint"><Icon name="info" /><span>払った人と受け取った人が同じです</span></div>}
    </Sheet>
  );
}

// ---- 台帳の1行を見る・直す・消す ----
// 下の帯は「編集する」。入れたときと同じ入力シートを中身入りで開き、同じ ID で上書きする（作成日時はそのまま＝精算の区切りが動かない）。
// 削除は右上の赤字（やることのシートと同じ位置）。精算の行は直させない（消して入れ直す）。
// お金のやることから載った行は、台帳では直させず、そのやることを開く（二か所で直すと食い違う）
export type LedgerEditor = { kind: 'receipt' } | { kind: 'car' } | { kind: 'task'; task: Task } | { kind: 'none' };
export function editorOf(l: Ledger): LedgerEditor {
  if (l.種別 === 'settle') return { kind: 'none' };
  const task = tasks.value.find((t) => t.台帳ID && t.台帳ID === l.ID);
  if (task) return { kind: 'task', task };
  const j = parseJson(l.車JSON, {} as Record<string, unknown>);
  // 車代の画面で入れた行（同行ID あり・合計だけの入力ではない）だけ車代の画面で開く。移行分の車の行はレシートの形で直す
  if (l.種別 === 'car' && j.同行ID && j.入力 !== '合計') return { kind: 'car' };
  return { kind: 'receipt' };
}
export function LedgerDetail({ ledger: l }: { ledger: Ledger }) {
  const items = itemsOf(l);
  const owed = owedOf(l);
  const fams = families.value;
  const [busy, setBusy] = useState(false);
  const c = l.大会ID ? contests.value.find((x) => x.ID === l.大会ID) : null;
  const ed = editorOf(l);
  const trip = ed.kind === 'car' ? tripRows(l) : [];
  async function remove() {
    const msg = trip.length > 1 ? `「${l.内容}」を削除しますか？同じ車代の記録の ${trip.length} 行のうち、この 1 行だけ消えます。残高も戻ります` : `「${l.内容}」を削除しますか？残高も戻ります`;
    if (!confirm(msg)) return;
    setBusy(true);
    try { await deleteLedger(l.ID); closeModal(); } catch { /* */ } finally { setBusy(false); }
  }
  function edit() {
    if (ed.kind === 'receipt') replaceModal({ type: 'receipt', edit: l });
    else if (ed.kind === 'car') replaceModal({ type: 'car', edit: l });
    else if (ed.kind === 'task') replaceModal({ type: 'task', contestId: ed.task.大会ID, task: ed.task });
  }
  const footer = ed.kind === 'none' ? undefined
    : <button class="save" disabled={busy} onClick={edit}><Icon name="edit" />{ed.kind === 'task' ? 'やることから直す' : '編集する'}</button>;
  return (
    <Sheet title={l.内容} onClose={closeModal} left={<button class="cancel" onClick={closeModal}>閉じる</button>}
      right={<button class="cancel right danger" aria-busy={busy} disabled={busy} onClick={remove}>{busy ? '削除中…' : '削除'}</button>}
      footer={footer}>
      <div class="empty" style="text-align:left;padding:4px 4px 10px">{fmtMD(l.日付)} {fmtDow(l.日付)} · {famJa(l.支払者)}が払った{c ? ` · ${c.コンテスト名}` : ''}{l.メモ ? ` · ${l.メモ}` : ''}</div>
      <Glass className="list">
        {items.map((it) => <div class="row"><div class="t">{it.label}<small class="wrap">{it.targets.map(famJa).join('・')}</small></div><div class="v">{yen(it.amount)}</div></div>)}
        <div class="rtotal"><span class="kicker">合計</span><span class="big">{yen(l.合計)}</span></div>
        {l.種別 !== 'settle' && <Split fams={fams} values={owed} style="margin-bottom:12px" />}
      </Glass>
      {l.種別 === 'settle' && <div class="hint"><Icon name="info" /><span>精算の行は直せません。金額や相手が違うときは、右上の「削除」で消してから入れ直してください（入れ直した記録が新しい区切りになります）</span></div>}
      {ed.kind === 'task' && <div class="hint"><Icon name="info" /><span>大会のやること「{ed.task.名前}」から載せた行です。直すときは、そのやることを開きます（支払いの記録も一緒に書き直されます）</span></div>}
      {trip.length > 1 && <div class="hint"><Icon name="directions_car" /><span>同じ車代の記録が {trip.length} 行あります。「編集する」で全部まとめて直せます</span></div>}
    </Sheet>
  );
}
