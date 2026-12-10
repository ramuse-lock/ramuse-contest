// 残高の内訳：1家庭ぶん。台帳の1行ごとに「この家庭の残高がいくら動いたか」と、その行のあとの残高を並べる。
// 「何のお金がいくらで、どう相殺されて今の金額になったか」を見るための画面（2026-12-10 藤本さん）
import { useState } from 'preact/hooks';
import { ledger, families, contests } from '../store';
import { computeBalance, yen, fmtMD, fmtDow, famJa, owedOf, num, ledgerIcon } from '../model';
import type { Ledger } from '../types';
import { Icon, Glass, Avatar, Sheet, Pill, Seg } from '../ui';
import { openModal, closeModal } from '../modal';

type Line = { l: Ledger; delta: number; after: number; late: string };

// その家庭の残高の動き。＋＝受け取る側へ、－＝払う側へ
export function deltaFor(l: Ledger, fam: string): number {
  const own = num(owedOf(l)[fam]);
  return (l.支払者 === fam ? num(l.合計) : 0) - own;
}

// 「受け取る ¥1,200」「払う ¥3,400」「0」
export function netText(n: number): string {
  if (Math.round(n) === 0) return '±0';
  return n > 0 ? `受け取る ${yen(n)}` : `払う ${yen(-n)}`;
}

function jaNames(s: string, fams: string[]) {
  return fams.reduce((acc, f) => acc.replace(new RegExp(f, 'g'), famJa(f)), s);
}

// この行がこの家庭にとって何だったかを、ひとことで
function why(l: Ledger, fam: string): string {
  const own = num(owedOf(l)[fam]);
  if (l.種別 === 'settle') {
    return l.支払者 === fam ? `精算で払った` : `精算で受け取った`;
  }
  if (l.支払者 === fam) {
    return own > 0
      ? `${yen(l.合計)} を立て替え（自分の分 ${yen(own)}）`
      : `${yen(l.合計)} を立て替え（自分の分なし）`;
  }
  return `${famJa(l.支払者)}が立て替え（${yen(l.合計)}）のうち自分の分`;
}

export function BalanceDetail({ fam: fam0 }: { fam: string }) {
  const fams = families.value;
  const [fam, setFam] = useState(fam0);
  const [order, setOrder] = useState<'new' | 'old'>('new');
  const [limit, setLimit] = useState(40);
  const bal = computeBalance(ledger.value, fams);

  // 日付の古い順（同じ日は入力順）に足していき、行ごとの「このあとの残高」を出す
  const rows = ledger.value
    .map((l) => ({ l, delta: deltaFor(l, fam) }))
    .filter((x) => Math.round(x.delta) !== 0)
    .sort((a, b) => (a.l.日付 === b.l.日付 ? (a.l.作成日時 < b.l.作成日時 ? -1 : 1) : a.l.日付 < b.l.日付 ? -1 : 1));

  // 精算のあとから入力された、それより前の日付の行。精算した時点の画面の金額と、今の計算がずれる原因になる
  const settles = rows.filter((x) => x.l.種別 === 'settle').map((x) => x.l);
  let run = 0;
  const lines: Line[] = rows.map(({ l, delta }) => {
    run += delta;
    const s = l.種別 === 'settle' ? undefined
      : settles.find((st) => st.日付 >= l.日付 && st.作成日時 && l.作成日時 && l.作成日時 > st.作成日時);
    return { l, delta, after: run, late: s ? `${fmtMD(s.日付)}の精算のあとに入力` : '' };
  });

  const tate = rows.filter((x) => x.l.種別 !== 'settle' && x.l.支払者 === fam).reduce((s, x) => s + x.delta, 0);
  const futan = rows.filter((x) => x.l.種別 !== 'settle' && x.l.支払者 !== fam).reduce((s, x) => s + x.delta, 0);
  const seisan = rows.filter((x) => x.l.種別 === 'settle').reduce((s, x) => s + x.delta, 0);
  const net = bal.net[fam] || 0;

  const shown = order === 'new' ? lines.slice().reverse() : lines;
  const visible = shown.slice(0, limit);

  return (
    <Sheet title="残高の内訳" onClose={closeModal} left={<span class="cancel" />} right={<button class="cancel right" onClick={closeModal}>閉じる</button>}>
      <div style="display:flex;gap:8px;justify-content:center;margin:2px 0 12px">
        {fams.map((f) => <Avatar fam={f} on={f === fam} onClick={() => { setFam(f); setLimit(40); }} />)}
      </div>

      <Glass className="list">
        <div class="row"><div class="t"><b>{famJa(fam)}</b><small>今の残高</small></div>
          <div class="v" style={`font-size:18px;color:${net > 0 ? 'var(--green)' : net < 0 ? 'var(--red)' : 'var(--ink)'}`}>{netText(net)}</div></div>
        <div class="row"><div class="t">他の家庭の分を立て替えた<small>自分が払ったうち、ほかの家庭の負担の合計</small></div><div class="v" style="color:var(--green)">+{yen(tate)}</div></div>
        <div class="row"><div class="t">ほかの家庭に立て替えてもらった<small>自分の負担の合計</small></div><div class="v" style="color:var(--red)">{yen(futan)}</div></div>
        <div class="row"><div class="t">精算（払った・受け取った）<small>払うと＋、受け取ると－</small></div><div class="v">{seisan >= 0 ? '+' : ''}{yen(seisan)}</div></div>
        <div class="row"><div class="t"><b>合計</b><small>＋なら受け取る、－なら払う</small></div><div class="v"><b>{net >= 0 ? '+' : ''}{yen(net)}</b></div></div>
      </Glass>

      <div class="empty" style="text-align:left;padding:12px 4px 6px;line-height:1.6">
        下の一覧は台帳の1行ごとに、{famJa(fam)}の残高がいくら動いたかです。右下の小さい数字が、その行までを足した残高です。行を押すと中身が見られます。
      </div>

      <div style="display:flex;justify-content:flex-end;margin:0 2px 8px">
        <Seg small options={[{ v: 'new', label: '新しい順' }, { v: 'old', label: '古い順' }]} value={order} onChange={(v) => setOrder(v)} />
      </div>

      <Glass className="list">
        {visible.map(({ l, delta, after, late }) => {
          const { icon, tile } = ledgerIcon(l);
          const c = l.大会ID ? contests.value.find((x) => x.ID === l.大会ID) : null;
          const title = l.種別 === 'settle' ? jaNames(l.内容, fams) : l.内容;
          const ctx = c && !l.内容.includes(c.コンテスト名) ? c.コンテスト名 : '';
          return (
            <button class="lrow" onClick={() => openModal({ type: 'ledger-detail', ledger: l })}>
              <span class={`tile ${tile}`}><Icon name={icon} /></span>
              <span class="nm">{title}{late && <> <Pill tone="p-mu">{late}</Pill></>}</span>
              {ctx && <span class="ctx">{ctx}</span>}
              <span class="ctx" style="color:var(--ink2,var(--mu))">{why(l, fam)}</span>
              <span class="meta">
                <span class="sub">{fmtMD(l.日付)} {fmtDow(l.日付)}</span>
                <span class="rt" style="flex-direction:column;align-items:flex-end;gap:1px">
                  <span class="amt" style={`color:${delta > 0 ? 'var(--green)' : 'var(--red)'}`}>{delta > 0 ? '+' : ''}{yen(delta)}</span>
                  <small style="font-size:10.5px;color:var(--mu);white-space:nowrap">残高 {after >= 0 ? '+' : ''}{yen(after)}</small>
                </span>
              </span>
            </button>
          );
        })}
        {lines.length === 0 && <div class="empty">この家庭のお金の動きはまだありません</div>}
      </Glass>
      {shown.length > limit && <button class="row glass" style="justify-content:center;color:var(--acc-ink);font-weight:600;margin-top:8px;padding:12px" onClick={() => setLimit(limit + 60)}>もっと見る（あと{shown.length - limit}件）</button>}
    </Sheet>
  );
}
