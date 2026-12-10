import { signal } from '@preact/signals';
import { ledger, families, contests } from '../store';
import { computeBalance, yen, fmtMD, fmtDow, famJa, itemsOf, owedOf, ledgerIcon, parseDate, num, transfersOf, settleMarks, splitAtSettle } from '../model';
import type { Transfer } from '../model';
import type { Ledger } from '../types';
import { Icon, Glass, Avatar, WhoChips, SectionHead, Pill } from '../ui';
import { openModal } from '../modal';
import { go } from '../router';
import { homeFam } from '../api';

const limit = signal(40);
const showSettle = signal(false);
const expanded = signal<Record<string, boolean>>({});

// 「精算 Airi → Rinka（NUMBER 2026）」のような内容の英名を日本語に
function jaNames(s: string, fams: string[]) {
  return fams.reduce((acc, f) => acc.replace(new RegExp(f, 'g'), famJa(f)), s);
}

// この端末の家庭（設定の「この端末：〇〇の家」）の言葉で 1 行
function MyLine({ me, ts }: { me: string; ts: Transfer[] }) {
  const pay = ts.filter((t) => t.from === me), get = ts.filter((t) => t.to === me);
  const parts = [...pay.map((t) => `${famJa(t.to)}に ${yen(t.amount)} 払う`), ...get.map((t) => `${famJa(t.from)}から ${yen(t.amount)} 受け取る`)];
  return <div class="myline"><b>{famJa(me)}の家：</b>{parts.length ? parts.join('・') : '貸し借りなし'}</div>;
}

type Entry = { kind: 'row'; l: Ledger } | { kind: 'settle'; date: string; rows: Ledger[] } | { kind: 'cut'; s: Ledger; fams: string[] };
type Group = { key: string; label: string; entries: Entry[] };

// 日付の新しい順に月で区切る。同じ日の精算はひとまとめ（移行分の精算で埋まらないように）。
// 家庭ごとの「前回の精算」の位置に「ここまで精算済み」の線を入れる（精算の行を隠している表示でも出す）
function buildGroups(rows0: Ledger[], cuts: Map<string, string[]>, allRows: Ledger[]): Group[] {
  const cutRows = allRows.filter((l) => cuts.has(l.ID));
  const rows = [...rows0, ...cutRows.map((l) => ({ ...l, __cut: true } as Ledger & { __cut?: boolean }))];
  const sorted = rows.slice().sort((a, b) => (a.日付 > b.日付 ? -1 : a.日付 < b.日付 ? 1 : ((b as { __cut?: boolean }).__cut ? 1 : 0) - ((a as { __cut?: boolean }).__cut ? 1 : 0)));
  const groups: Group[] = [];
  const thisYear = new Date().getFullYear();
  sorted.forEach((l) => {
    const d = parseDate(l.日付);
    const key = d ? `${d.getFullYear()}-${d.getMonth() + 1}` : '—';
    const label = !d ? '日付なし' : d.getFullYear() === thisYear ? `${d.getMonth() + 1}月` : `${d.getFullYear()}年${d.getMonth() + 1}月`;
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, label, entries: [] }; groups.push(g); }
    if ((l as { __cut?: boolean }).__cut) { g.entries.push({ kind: 'cut', s: l, fams: cuts.get(l.ID) || [] }); return; }
    if (l.種別 !== 'settle') { g.entries.push({ kind: 'row', l }); return; }
    // 同じ日の精算は、間に立替がはさまっていても1つにまとめる
    const found = g.entries.find((e) => e.kind === 'settle' && e.date === l.日付);
    if (found && found.kind === 'settle') found.rows.push(l);
    else g.entries.push({ kind: 'settle', date: l.日付, rows: [l] });
  });
  return groups;
}

export function Money() {
  const fams = families.value;
  const bal = computeBalance(ledger.value, fams);
  const all = ledger.value.filter((l) => showSettle.value || l.種別 !== 'settle');
  const marks = settleMarks(ledger.value, fams);
  const groups = buildGroups(all, marks.cuts, ledger.value);
  const y = new Date().getFullYear();
  const yearTotal = ledger.value.filter((l) => String(l.日付).startsWith(String(y)) && l.種別 !== 'settle').reduce((s, l) => s + num(l.合計), 0);
  const merged = transfersOf(bal.net, fams);
  const me = fams.includes(homeFam.value) ? homeFam.value : '';
  // この端末の家庭がかかわる送金を先頭に
  const sortMe = (ts: Transfer[]) => (me ? [...ts.filter((t) => t.from === me || t.to === me), ...ts.filter((t) => t.from !== me && t.to !== me)] : ts);
  const shownT = sortMe(merged);
  // 前回の精算は家庭ごとに違う（アイリ・リンカ 11/21、ミハ 9/1 など）。この端末の家庭が分かればその家庭のもの、分からなければ家庭ごとに（見直し P2-3）
  const lastOf = Object.fromEntries(fams.map((f) => [f, splitAtSettle(ledger.value, f).settle]));
  const lastText = (() => {
    if (me) { const s = lastOf[me]; return s ? `${famJa(me)}の前回の精算：${fmtMD(s.日付)} ${jaNames(s.内容, fams).replace(/^精算\s*/, '').replace(/（.*）$/, '')} ${yen(s.合計)}` : `${famJa(me)}はまだ精算の記録がありません`; }
    const byDate = new Map<string, string[]>();
    fams.forEach((f) => { const s = lastOf[f]; const k = s ? fmtMD(s.日付) : 'なし'; byDate.set(k, [...(byDate.get(k) || []), famJa(f)]); });
    if (byDate.size === 1 && byDate.has('なし')) return 'まだ精算の記録はありません';
    return '前回の精算：' + [...byDate.entries()].map(([d, fs]) => `${fs.join('・')} ${d}`).join('／');
  })();
  let shown = 0;
  return (
    <>
      <div class="hd"><span class="title">お金</span>
        <span class="acts">
          {/* 右下の＋をやめて見出しへ。右寄せの金額や最後の行にかぶせない */}
          <button class="btn pri" onClick={() => openModal({ type: 'ledger-choose' })}><Icon name="add" />記録する</button>
          <button class="icnbtn" aria-label="設定" onClick={() => go('/settings')}><Icon name="settings" /></button>
        </span>
      </div>
      <Glass className="balcard">
        {merged.length === 0 ? (
          <>
            <div class="kicker">貸し借り</div>
            <div class="allclear"><Icon name="check_circle" />全員精算済み</div>
          </>
        ) : (
          <>
            {/* メインはまとめた送金だけ（2026-12-10 社長）。相手ごとの貸し借りとまとめ方は、行を押した詳細で */}
            <div class="sendhd"><span class="kicker">誰が誰にいくら</span></div>
            {me && <MyLine me={me} ts={shownT} />}
            {shownT.map((t) => {
              const mine = !!me && (t.from === me || t.to === me);
              return (
                <button class={`sendrow${mine ? ' me' : ''}`} onClick={() => openModal({ type: 'plan', from: t.from, to: t.to })} aria-label={`${famJa(t.from)}から${famJa(t.to)}への ${yen(t.amount)} の計算を見る`}>
                  <Avatar fam={t.from} />
                  <span class="t">{famJa(t.from)} → {famJa(t.to)}<small>どう計算したか</small></span>
                  <span class="v">{yen(t.amount)}</span>
                  <Icon name="chevron_right" />
                </button>
              );
            })}
          </>
        )}
        <div class="settlebar">
          <span class="lastst">{lastText}</span>
          <button class="btn" onClick={() => openModal({ type: 'settle', suggest: shownT })}><Icon name="swap_horiz" />精算を記録する</button>
        </div>
      </Glass>
      <div class="sec">
        <SectionHead title="支払いの記録" more={`今年の支払い ${yen(yearTotal)}`} />
        {/* ほかの「どちらか 1 つ」と同じ .seg にそろえる */}
        <div class="seg inline">
          <button type="button" class={showSettle.value ? '' : 'on'} aria-pressed={!showSettle.value} onClick={() => (showSettle.value = false)}>支払いだけ</button>
          <button type="button" class={showSettle.value ? 'on' : ''} aria-pressed={showSettle.value} onClick={() => (showSettle.value = true)}>精算も表示</button>
        </div>
        {groups.map((g) => {
          if (shown >= limit.value) return null;
          const entries = g.entries.filter(() => shown++ < limit.value);
          if (!entries.length) return null;
          return (
            <>
              <div class="month">{g.label}</div>
              <Glass className="list">
                {entries.map((e) => e.kind === 'row' ? <LedgerRow l={e.l} late={marks.late.get(e.l.ID)} />
                  : e.kind === 'cut' ? <CutLine s={e.s} fams={e.fams} />
                  : <SettleGroup date={e.date} rows={e.rows} />)}
              </Glass>
            </>
          );
        })}
        {shown >= limit.value && <button class="row glass" style="justify-content:center;color:var(--acc-ink);font-weight:600;margin-top:8px;padding:12px" onClick={() => (limit.value += 60)}>もっと見る</button>}
        {groups.length === 0 && <Glass className="list"><div class="empty">まだ記録がありません</div></Glass>}
      </div>
    </>
  );
}

function SettleGroup({ date, rows }: { date: string; rows: Ledger[] }) {
  const open = !!expanded.value[date];
  const total = rows.reduce((s, l) => s + num(l.合計), 0);
  if (rows.length === 1) return <LedgerRow l={rows[0]} />;
  return (
    <>
      <button class="lrow" onClick={() => (expanded.value = { ...expanded.value, [date]: !open })}>
        <span class="tile t-green"><Icon name="swap_horiz" /></span>
        <span class="nm">精算 {rows.length}件</span>
        <span class="meta">
          <span class="sub">{fmtMD(date)} {fmtDow(date)} · まとめて表示</span>
          <span class="rt">
            <span class="amt">{yen(total)}</span>
            <Icon name={open ? 'expand_less' : 'expand_more'} style="color:var(--mu)" />
          </span>
        </span>
      </button>
      {open && rows.map((l) => <LedgerRow l={l} sub />)}
    </>
  );
}

// 「ここまで精算済み」の線。この精算より前に入力した、この家庭の分が済み
function CutLine({ s, fams }: { s: Ledger; fams: string[] }) {
  return (
    <div class="cutline" role="separator">
      <span>ここまで精算済み · {fmtMD(s.日付)} {jaNames(s.内容, families.value)}<small>{fams.map(famJa).join('・')}の、この記録より前に入力した分</small></span>
    </div>
  );
}

function LedgerRow({ l, sub, late }: { l: Ledger; sub?: boolean; late?: Ledger }) {
  const { icon, tile } = ledgerIcon(l);
  const items = itemsOf(l);
  const owed = owedOf(l);
  const targets = Object.keys(owed).filter((f) => owed[f] > 0);
  const c = l.大会ID ? contests.value.find((x) => x.ID === l.大会ID) : null;
  const isSettle = l.種別 === 'settle';
  // 区切り（·）の所でだけ折り返す。言葉の途中（「内／訳」）で割らない
  // 「内訳◯件」は右の丸の数で分かるので出さない（折り返して 1 語だけ残る・点から始まる行になっていた。見直し P2-11）
  const parts = [`${fmtMD(l.日付)} ${fmtDow(l.日付)}`, ...(isSettle ? [] : [`${famJa(l.支払者)}が払った`])];
  // 大会名は日付の行に足すと長さで切れるので、独立した行にして折り返す
  const ctx = !isSettle && c && !l.内容.includes(c.コンテスト名) ? c.コンテスト名 : '';
  // 何に払ったかは全幅で折り返し、金額はその下の行へ。横並びにすると名前が「…」で切れる
  return (
    <button class={`lrow${sub ? ' sub-row' : ''}`} onClick={() => openModal({ type: 'ledger-detail', ledger: l })}>
      {!sub && <span class={`tile ${tile}`}><Icon name={icon} /></span>}
      <span class="nm">{isSettle ? jaNames(l.内容, families.value) : l.内容}{isSettle && !sub && <Pill tone="p-ok">済</Pill>}{late && <Pill tone="p-wn" icon="info">{fmtMD(late.日付)}の精算のあとに入力</Pill>}</span>
      {ctx && <span class="ctx">{ctx}</span>}
      <span class="meta">
        <span class="sub wrap">{parts.map((p, i) => <>{i > 0 && ' · '}<span class="nb">{p}</span></>)}</span>
        <span class="rt">
          {!isSettle && targets.length > 0 && <WhoChips fams={targets} />}
          {/* 支払い・精算の金額は符号なしの墨。精算は緑の印と「済」で分かる */}
          <span class="amt">{yen(l.合計)}</span>
        </span>
      </span>
    </button>
  );
}
