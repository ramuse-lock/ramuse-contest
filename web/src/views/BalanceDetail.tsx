// 残高の内訳：1家庭ぶん。「何のお金がいくらで、どう相殺されて今の金額になったか」を、上から足していって答えが出る形で見せる（2026-12-10 藤本さん）。
// 繰り越し（前回の精算の時点の残り）→ 今回の分を入力した順に 1 行ずつ → 今の残高。済んだ分は畳む。相手ごと（誰にいくら）も出す。
// 区切りは model.ts の splitAtSettle（入力した順で引く。日付ではない）
import { useState } from 'preact/hooks';
import { ledger, families, contests } from '../store';
import { computeBalance, yen, fmtMD, fmtDow, famJa, owedOf, num, ledgerIcon, splitAtSettle, pairwise, transfersOf, settleTo, signedYen, netText, inputOrder, pairTransfers, mergePlan, netOfTransfers } from '../model';
import type { BalLine, Pair } from '../model';
import type { Ledger } from '../types';
import { Icon, Glass, Sheet, Pill, Seg } from '../ui';
import { openModal, closeModal } from '../modal';

export { netText };

export function jaNames(s: string, fams: string[]) {
  return fams.reduce((acc, f) => acc.replace(new RegExp(f, 'g'), famJa(f)), s);
}

// この行がこの家庭にとって何だったかを、ひとことで（誰がいくら立て替えて、自分の分はいくらか）
function why(l: Ledger, fam: string): string {
  const own = num(owedOf(l)[fam]);
  if (l.種別 === 'settle') {
    const to = settleTo(l);
    return l.支払者 === fam ? `精算で${famJa(to)}に ${yen(l.合計)} 払った` : `精算で${famJa(l.支払者)}から ${yen(l.合計)} 受け取った`;
  }
  if (l.支払者 === fam) {
    return own > 0
      ? `${famJa(fam)}が ${yen(l.合計)} 立て替え · 自分の分 ${yen(own)}`
      : `${famJa(fam)}が ${yen(l.合計)} 立て替え · 自分の分なし`;
  }
  return `${famJa(l.支払者)}が ${yen(l.合計)} 立て替え · 自分の分 ${yen(own)}`;
}

// 字の色は濃い緑・濃い赤（--green-ink／--red-ink）。＋−や「払う・受け取る」の言葉と一緒に出し、色だけに頼らない
const tone = (n: number) => (Math.round(n) > 0 ? 'var(--green-ink)' : Math.round(n) < 0 ? 'var(--red-ink)' : 'var(--ink)');

/** 組ごとの差し引きの式。お金の画面と内訳の両方で使う。＋＝前に書いた家庭（A）が払う額が増える */
export function PairCalc({ p, onOpen }: { p: Pair; onOpen?: () => void }) {
  const A = famJa(p.a), B = famJa(p.b);
  const owe = Math.round(p.owe);
  const lines: [string, number][] = [
    [`${A}の分を${B}が立て替えた`, p.aByB],
    [`${B}の分を${A}が立て替えた`, -p.bByA],
    [`${A}が${B}に精算で払った`, -p.aPaidB],
  ];
  if (p.bPaidA) lines.push([`${B}が${A}に精算で払った`, p.bPaidA]);
  if (Math.round(p.ring)) lines.push(['3 家庭でぐるっと回る分を差し引き', p.ring]);
  return (
    <div class="paircalc">
      <div class="pc-hd">{A} と {B}<small>＋＝{A}が{B}に払う分が増える</small></div>
      {lines.map(([t, v]) => <div class="pc-row"><span>{t}</span><span class="n">{signedYen(v)}</span></div>)}
      <div class="pc-row pc-tot"><span>差し引き</span><span class="n">{owe === 0 ? '精算済み' : owe > 0 ? `${A} → ${B} ${yen(owe)}` : `${B} → ${A} ${yen(-owe)}`}</span></div>
      {onOpen && <button type="button" class="pc-open" onClick={onOpen}>{A}と{B}の間の 1 行ずつを見る<Icon name="chevron_right" /></button>}
    </div>
  );
}

/** 3 家庭でぐるっと回る分の説明（輪を消したときだけ）。PairCalc の並びの下に 1 行 */
export function RingNote({ pairs }: { pairs: Pair[] }) {
  const m = pairs.reduce((x, p) => Math.max(x, Math.round(Math.abs(p.ring))), 0);
  if (!m) return null;
  return <div class="hint" style="margin:6px 0 0"><Icon name="sync" /><span>3 家庭でぐるっと回る {yen(m)}（アイリ・ミハ・リンカが互いに同じ額を払い合う形）は差し引いています。各家庭の残高は変わりません</span></div>;
}

// ---- 精算のしかた（お金の画面の送金の行を押したとき）。2026-12-10 社長「お金のメインの画面はまとめて表示のみでOK、
// 詳細を開いたら相手ごとに見えたらいい。詳細でまとめての精算方法が可視化されてればOK」
// ①相手ごとの貸し借り（押すと 2 家庭の間）②まとめ方の式 ③払うと全員 0 ④家庭の全体へ。どの行から開いても同じ（押した送金を強調）
export function SettlePlan({ from: f0, to: t0 }: { from?: string; to?: string }) {
  const fams = families.value;
  const bal = computeBalance(ledger.value, fams);
  const pairs = pairwise(ledger.value, fams);
  const pt = pairTransfers(pairs);
  const merged = transfersOf(bal.net, fams);
  const plan = mergePlan(pt);
  const after = netOfTransfers(merged, fams);
  const allZero = fams.every((f) => Math.round(bal.net[f] - after[f]) === 0);
  const ring = pairs.reduce((x, p) => Math.max(x, Math.round(Math.abs(p.ring))), 0);
  const isFocus = (t: { from: string; to: string }) => t.from === f0 && t.to === t0;
  return (
    <Sheet title="精算のしかた" onClose={closeModal} left={<span class="cancel" />} right={<button class="cancel right" onClick={closeModal}>閉じる</button>}>
      <Glass className="list">
        {merged.map((t) => (
          <div class={`row plan-send${isFocus(t) ? ' on' : ''}`}><div class="t"><b>{famJa(t.from)} → {famJa(t.to)}</b><small class="wrap">{isFocus(t) ? '押した送金' : 'まとめた送金'}</small></div><div class="v">{yen(t.amount)}</div></div>
        ))}
        {merged.length === 0 && <div class="empty">全員精算済みです</div>}
      </Glass>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">① 相手ごとの貸し借り</span><span class="kicker" style="text-transform:none;letter-spacing:0">押すと 1 行ずつ</span></div>
        <Glass className="list">
          {pairs.map((p) => {
            const o = Math.round(p.owe);
            const fr = o >= 0 ? p.a : p.b, to = o >= 0 ? p.b : p.a;
            return (
              <button class="row" onClick={() => openModal({ type: 'pair', a: fr, b: to })}>
                <div class="t">{o === 0 ? `${famJa(p.a)}と${famJa(p.b)}` : `${famJa(fr)} → ${famJa(to)}`}<small class="wrap">{famJa(p.a)}と{famJa(p.b)}の間だけで差し引いた額（最初から今まで）</small></div>
                <div class="v">{o === 0 ? '貸し借りなし' : yen(Math.abs(o))}</div><Icon name="chevron_right" style="color:var(--mu2)" />
              </button>
            );
          })}
          {ring > 0 && <div class="row"><div class="t"><small class="wrap">3 家庭でぐるっと回る {yen(ring)}（互いに同じ額を払い合う形）は、上の額から差し引いています</small></div></div>}
        </Glass>
      </div>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">② まとめ方</span></div>
        <Glass className="list plan-how">
          {plan.reroutes.length === 0 ? (
            <div class="row"><div class="t">相手ごとの額がそのまま送金です<small class="wrap">回す分（付け替え）はありません</small></div></div>
          ) : (
            <>
              {plan.reroutes.map((r) => (
                <div class="plan-route">
                  <div class="plan-fig" aria-hidden="true">
                    <span>{famJa(r.from)}</span><i>{yen(r.amount)} →</i><span>{famJa(r.via)}</span><i>{yen(r.amount)} →</i><span>{famJa(r.to)}</span>
                    <em>⇒</em><span>{famJa(r.from)}</span><i>{yen(r.amount)} →</i><span>{famJa(r.to)}</span>
                  </div>
                  <div class="plan-say">{famJa(r.from)} → {famJa(r.via)} の {yen(r.amount)} を、{famJa(r.via)}の代わりに{famJa(r.to)}へ払います（{famJa(r.via)}は{famJa(r.to)}に払う分がその額だけ減ります）。送る回数が 1 回減り、各家庭の残高は変わりません</div>
                </div>
              ))}
              {plan.lines.map((l) => (
                <div class={`plan-eq${isFocus(l) ? ' on' : ''}`}>
                  <span class="lb">{famJa(l.from)} → {famJa(l.to)}</span>
                  <span class="n">{yen(l.base)}{l.steps.map((s) => ` ${s.sign > 0 ? '＋' : '−'} ${yen(s.amount)}`).join('')} ＝ <b>{l.result > 0 ? yen(l.result) : `${yen(0)}（送らない）`}</b></span>
                </div>
              ))}
            </>
          )}
        </Glass>
      </div>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">③ この送金で精算すると</span></div>
        <Glass className="list">
          {fams.map((f) => (
            <div class="row"><div class="t">{famJa(f)}<small class="wrap">今 {netText(bal.net[f])} → 精算のあと {netText(bal.net[f] - after[f])}</small></div></div>
          ))}
          <div class="row tot-row"><div class="t"><b>{allZero ? '全員 ±¥0（全員精算済み）になります' : '0 にならない家庭があります'}</b></div></div>
        </Glass>
      </div>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">④ 家庭ごとの全体</span></div>
        <Glass className="list">
          {fams.map((f) => (
            <button class="row" onClick={() => openModal({ type: 'balance', fam: f })}>
              <div class="t">{famJa(f)}の全体を見る<small class="wrap">前回の精算からの 1 行ずつと、繰り越し</small></div><Icon name="chevron_right" style="color:var(--mu2)" />
            </button>
          ))}
        </Glass>
      </div>
    </Sheet>
  );
}

// ---- 2 家庭の間の内訳（送金の行を押したとき）。頭は押した額と同じ ----
// 中身：その 2 家庭の間の立て替え（どちらがどの行でいくら）と精算、最後に差し引き。家庭全体は下の「〇〇の全体を見る」から
export function PairDetail({ a, b }: { a: string; b: string }) {
  const fams = families.value;
  const [limit, setLimit] = useState(60);
  const p = pairwise(ledger.value, fams).find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
  if (!p) return null;
  const sign = p.a === a ? 1 : -1;
  const owe = Math.round(p.owe * sign); // a が b に払う額
  const from = owe >= 0 ? a : b, to = owe >= 0 ? b : a;
  // 1 行ずつ：from が to に払う額が増える（＋）・減る（−）
  const rows = inputOrder(ledger.value).map((l) => {
    const o = owedOf(l);
    let d = 0, what = '';
    if (l.種別 === 'settle') {
      if (l.支払者 === from && num(o[to])) { d = -num(o[to]); what = `精算で${famJa(from)}が${famJa(to)}に払った`; }
      else if (l.支払者 === to && num(o[from])) { d = num(o[from]); what = `精算で${famJa(to)}が${famJa(from)}に払った`; }
    } else if (l.支払者 === to && num(o[from])) { d = num(o[from]); what = `${famJa(to)}が立て替えた、${famJa(from)}の分`; }
    else if (l.支払者 === from && num(o[to])) { d = -num(o[to]); what = `${famJa(from)}が立て替えた、${famJa(to)}の分`; }
    return { l, d, what };
  }).filter((x) => x.d).reverse();
  const raw = rows.reduce((s, x) => s + x.d, 0);
  const ring = Math.round(p.ring * sign) * (owe >= 0 ? 1 : -1);
  const shown = rows.slice(0, limit);
  return (
    <Sheet title={`${famJa(from)}と${famJa(to)}の間`} onClose={closeModal} left={<span class="cancel" />} right={<button class="cancel right" onClick={closeModal}>閉じる</button>}>
      <Glass className="list">
        <div class="row"><div class="t"><b>{owe === 0 ? '貸し借りなし' : `${famJa(from)} → ${famJa(to)}`}</b><small class="wrap">2 家庭の間だけの差し引き（最初から今まで）</small></div>
          <div class="v" style="font-size:20px">{yen(Math.abs(owe))}</div></div>
      </Glass>
      <div class="sec">
        <div class="sec-hd"><span class="kicker">1 行ずつ（新しい順）</span><span class="kicker" style="text-transform:none;letter-spacing:0">＋＝{famJa(from)}が払う分が増える</span></div>
        <Glass className="list">
          {shown.map(({ l, d, what }) => {
            const { icon, tile } = ledgerIcon(l);
            const c = l.大会ID ? contests.value.find((y) => y.ID === l.大会ID) : null;
            const title = l.種別 === 'settle' ? jaNames(l.内容, fams) : l.内容;
            return (
              <button class="lrow" onClick={() => openModal({ type: 'ledger-detail', ledger: l })}>
                <span class={`tile ${tile}`}><Icon name={icon} /></span>
                <span class="nm">{title}</span>
                {c && !l.内容.includes(c.コンテスト名) && <span class="ctx">{c.コンテスト名}</span>}
                <span class="ctx">{what}</span>
                <span class="meta">
                  <span class="sub wrap">{fmtMD(l.日付)} {fmtDow(l.日付)}</span>
                  <span class="rt"><span class="amt">{signedYen(d)}</span></span>
                </span>
              </button>
            );
          })}
          {rows.length > limit && <button class="row" style="justify-content:center;color:var(--acc-ink);font-weight:600" onClick={() => setLimit(limit + 60)}>もっと前を見る（あと{rows.length - limit}件）</button>}
          {rows.length === 0 && <div class="empty">2 家庭の間のお金の動きはありません</div>}
          {ring !== 0 && <div class="row"><div class="t">3 家庭でぐるっと回る分を差し引き<small class="wrap">3 家庭が互いに同じ額を払い合う形になる分。各家庭の残高は変わりません</small></div><div class="v">{signedYen(ring)}</div></div>}
          <div class="row tot-row"><div class="t"><b>差し引き</b><small class="wrap">{rows.length}件の合計 {signedYen(raw)}{ring ? ` ・ぐるっと回る分 ${signedYen(ring)}` : ''}</small></div>
            <div class="v"><b>{owe === 0 ? '精算済み' : `${famJa(from)} → ${famJa(to)} ${yen(Math.abs(owe))}`}</b></div></div>
        </Glass>
      </div>
      <div class="sec">
        <Glass className="list">
          {[from, to].map((f) => (
            <button class="row" onClick={() => openModal({ type: 'balance', fam: f })}>
              <div class="t">{famJa(f)}の全体を見る<small class="wrap">ほかの家庭との分もふくめた、{famJa(f)}の残高の内訳</small></div><Icon name="chevron_right" style="color:var(--mu2)" />
            </button>
          ))}
        </Glass>
      </div>
    </Sheet>
  );
}

function LineRow({ x, fam, fams, settleDate }: { x: BalLine; fam: string; fams: string[]; settleDate?: string }) {
  const { l, delta, after, late } = x;
  const { icon, tile } = ledgerIcon(l);
  const c = l.大会ID ? contests.value.find((y) => y.ID === l.大会ID) : null;
  const title = l.種別 === 'settle' ? jaNames(l.内容, fams) : l.内容;
  const ctx = c && !l.内容.includes(c.コンテスト名) ? c.コンテスト名 : '';
  return (
    <button class="lrow" onClick={() => openModal({ type: 'ledger-detail', ledger: l })}>
      <span class={`tile ${tile}`}><Icon name={icon} /></span>
      <span class="nm">{title}{late && settleDate && <> <Pill tone="p-wn" icon="info">{fmtMD(settleDate)}の精算のあとに入力</Pill></>}</span>
      {ctx && <span class="ctx">{ctx}</span>}
      <span class="ctx">{why(l, fam)}</span>
      <span class="meta">
        <span class="sub wrap">{fmtMD(l.日付)} {fmtDow(l.日付)}</span>
        <span class="rt col">
          <span class={`amt ${Math.round(delta) > 0 ? 'mv-pos' : Math.round(delta) < 0 ? 'mv-neg' : ''}`}>{signedYen(delta)}</span>
          <small class="after">この行のあと {signedYen(after)}</small>
        </span>
      </span>
    </button>
  );
}

export function BalanceDetail({ fam: fam0 }: { fam: string }) {
  const fams = families.value;
  const [fam, setFam] = useState(fam0);
  const [showDone, setShowDone] = useState(false);
  const [showCalc, setShowCalc] = useState(false);
  const [limit, setLimit] = useState(60);
  const bal = computeBalance(ledger.value, fams);
  const sp = splitAtSettle(ledger.value, fam);
  const net = bal.net[fam] || 0;
  const st = sp.settle;
  const curSum = sp.current.reduce((s, x) => s + x.delta, 0);
  const lateN = sp.current.filter((x) => x.late).length;

  // 相手ごと（この家庭から見て）。owe>0＝この家庭が払う
  const pairs = pairwise(ledger.value, fams).filter((p) => p.a === fam || p.b === fam);
  const vs = pairs.map((p) => ({ p, other: p.a === fam ? p.b : p.a, owe: p.a === fam ? p.owe : -p.owe }));
  const merged = transfersOf(bal.net, fams).filter((t) => t.from === fam || t.to === fam);
  const mergedDiffers = merged.length !== vs.filter((v) => Math.round(v.owe) !== 0).length
    || merged.some((t) => !vs.some((v) => v.other === (t.from === fam ? t.to : t.from) && Math.round(Math.abs(v.owe)) === t.amount));

  const doneShown = sp.done.slice(-limit);

  return (
    <Sheet title="残高の内訳" onClose={closeModal} left={<span class="cancel" />} right={<button class="cancel right" onClick={closeModal}>閉じる</button>}>
      <div class="baltabs">
        <Seg options={fams.map((f) => ({ v: f, label: famJa(f) }))} value={fam} onChange={(f) => { setFam(f); setShowDone(false); setLimit(60); }} />
      </div>

      <Glass className="list">
        <div class="row"><div class="t"><b>{famJa(fam)}</b><small>今の残高</small></div>
          <div class="v" style={`font-size:18px;color:${tone(net)}`}>{netText(net)}</div></div>
      </Glass>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">相手ごと（最初からの通算）</span></div>
        <Glass className="list">
          {vs.map((v) => (
            <button class="row" onClick={() => openModal({ type: 'pair', a: fam, b: v.other })}><div class="t">{famJa(v.other)}との間<small class="wrap">{Math.round(v.owe) === 0 ? '貸し借りなし' : v.owe > 0 ? `${famJa(fam)}が${famJa(v.other)}に払う` : `${famJa(v.other)}が${famJa(fam)}に払う`} · 押すと 1 行ずつ</small></div>
              <div class="v">{Math.round(v.owe) === 0 ? '精算済み' : v.owe > 0 ? `払う ${yen(v.owe)}` : `受け取る ${yen(-v.owe)}`}</div><Icon name="chevron_right" style="color:var(--mu2)" /></button>
          ))}
          <div class="row"><div class="t"><small class="wrap">ここは最初からの通算を相手ごとに差し引いた額です。下の「{st ? `${fmtMD(st.日付)}の精算から今まで` : 'これまでの分'}」は前回の精算で区切って足した額です。数え方は違いますが、答え（{netText(net)}）は同じです</small></div></div>
          {mergedDiffers && merged.length > 0 && (
            <div class="row"><div class="t">まとめると<small class="wrap">回数を減らす送り方（お金の画面の「まとめる」）</small></div>
              <div class="v" style="text-align:right">{merged.map((t) => <div>{t.from === fam ? `${famJa(t.to)}に払う ${yen(t.amount)}` : `${famJa(t.from)}から ${yen(t.amount)}`}</div>)}</div></div>
          )}
          <button class="row" style="justify-content:center;color:var(--acc-ink);font-weight:600;font-size:13px" onClick={() => setShowCalc(!showCalc)}>
            <Icon name={showCalc ? 'expand_less' : 'expand_more'} />{showCalc ? '計算を閉じる' : 'どう計算しているか'}
          </button>
          {showCalc && vs.map((v) => <PairCalc p={v.p} onOpen={() => openModal({ type: 'pair', a: v.p.a, b: v.p.b })} />)}
          {showCalc && <RingNote pairs={pairwise(ledger.value, fams)} />}
        </Glass>
      </div>

      <div class="sec">
        <div class="sec-hd"><span class="kicker">{st ? `${fmtMD(st.日付)}の精算から今まで` : 'これまでの分'}</span></div>
        <Glass className="list">
          <div class="row">
            <div class="t">{st ? '繰り越し' : '精算はまだありません'}
              <small class="wrap">{st ? `${fmtMD(st.日付)} ${jaNames(st.内容, fams)} ${yen(st.合計)} を記録した時点で残っていた分（精算の額が残高ぴったりでなかった分や、その精算に入らなかったほかの家庭との分）` : '全部の行が今回の分です'}</small></div>
            <div class="v" style={`color:${tone(sp.carry)}`}>{signedYen(sp.carry)}</div>
          </div>
          {sp.current.map((x) => <LineRow x={x} fam={fam} fams={fams} settleDate={st?.日付} />)}
          {sp.current.length === 0 && <div class="empty">前回の精算のあとの記録はまだありません</div>}
          <div class="row tot-row">
            <div class="t"><b>今の残高</b><small class="wrap">繰り越し {signedYen(sp.carry)} ＋ 今回の分 {signedYen(curSum)}（{sp.current.length}件{lateN ? `・うち精算のあとに入った前の日付 ${lateN}件` : ''}）</small></div>
            <div class="v" style={`font-size:16px;color:${tone(net)}`}><b>{netText(net)}</b></div>
          </div>
        </Glass>
      </div>

      {st && sp.done.length > 0 && (
        <div class="sec">
          <button class="row glass" style="justify-content:center;color:var(--acc-ink);font-weight:600;padding:12px" onClick={() => setShowDone(!showDone)}>
            <Icon name={showDone ? 'expand_less' : 'expand_more'} />{showDone ? '済んだ分を閉じる' : `済んだ分（${fmtMD(st.日付)}の精算まで・${sp.done.length}件）を見る`}
          </button>
          {showDone && (
            <>
              {sp.done.length > limit && <button class="row glass" style="justify-content:center;color:var(--acc-ink);font-weight:600;margin-top:8px;padding:12px" onClick={() => setLimit(limit + 60)}>もっと前を見る（あと{sp.done.length - limit}件）</button>}
              <Glass className="list" style="margin-top:8px">
                {doneShown.map((x) => <LineRow x={x} fam={fam} fams={fams} />)}
              </Glass>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
