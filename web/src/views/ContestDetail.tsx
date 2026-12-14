import { IS_KID } from '../api';
import { contests, tasks, today, past, ledger, families } from '../store';
import { tasksOf, daysUntil, fmtMD, fmtDow, docsOf, taskIcon, taskAmount, taskAmountText, yen, MONEY_KINDS, contestStatus, participation, PARTICIPATION_LABEL, finalAdvanced, passedPrelim, owedOf, num, famJa, ledgerIcon } from '../model';
import type { Task, Ledger } from '../types';
import { Icon, Pill, TypeBadge, Glass, Check, SectionHead, Split } from '../ui';
import { go } from '../router';
import { resultTone, resultIcon } from './Contests';
import { openModal } from '../modal';
import { saveTasks } from '../store';

// 会場名でGoogleマップを引く。住所まで持っていないので、名前で検索させるのがいちばん外れない
const mapUrl = (venue: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue)}`;

// Instagramのマークは Material Symbols に無いので自前で描く
function InstagramMark() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="5.4" />
      <circle cx="12" cy="12" r="4.1" />
      <circle cx="17.7" cy="6.4" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ContestDetail({ id }: { id: string }) {
  const c = contests.value.find((x) => x.ID === id);
  if (!c) return <><div class="back"><button onClick={() => go('/contests')}><Icon name="arrow_back_ios_new" />大会</button></div><div class="empty">見つかりませんでした</div></>;
  const ts = tasksOf(tasks.value, c.ID);
  const shown = IS_KID ? ts.filter((t) => t.当日 && !MONEY_KINDS.includes(t.種別)) : ts;
  const d = daysUntil(c.開催日, today.value);
  const docs = docsOf(c);
  const status = contestStatus(c, ts, today.value);
  const part = participation(c, ts, contests.value);
  const prelims = c.ラウンド === '決勝' && c.シリーズ名 ? past.value.filter((x) => x.ラウンド === '予選' && x.シリーズ名 === c.シリーズ名 && x.結果) : [];
  const prelim = prelims.find(passedPrelim) || prelims[0] || null;
  return (
    <>
      <div class="back">
        <button style="display:flex;align-items:center;gap:4px" onClick={() => history.length > 1 ? history.back() : go('/contests')}><Icon name="arrow_back_ios_new" />大会</button>
        {!IS_KID && <button class="icnbtn" style="margin-left:auto" aria-label="編集" onClick={() => (openModal({ type: 'contest', contest: c }))}><Icon name="edit" /></button>}
      </div>
      {/* 見出し：シリーズ名を小見出しにして上へ。大会名のあと、種別・状態・部門・予選結果を1行に */}
      <div class="dt-hd">
        {c.シリーズ名 && <div class="kick"><Icon name="flag" />{c.シリーズ名}</div>}
        <div class="name">{c.コンテスト名}</div>
        <div class="tags">
          <TypeBadge round={c.ラウンド} />
          {finalAdvanced(c, contests.value) && <Pill tone="p-ok" icon="check_circle">進出決定</Pill>}
          {part !== 'confirmed' && <Pill tone="p-mu" icon={part === 'unentered' ? 'edit_note' : 'hourglass_empty'}>{PARTICIPATION_LABEL[part]}</Pill>}
          {!IS_KID && part === 'confirmed' && <Pill tone={status === '完了' ? 'p-mu' : status === '会計待ち' ? 'p-wn' : 'p-blue'}>{status}</Pill>}
          {c.部門 && <span>{c.部門}</span>}
          {prelim && <span>予選 {prelim.結果詳細 ? `${prelim.結果詳細}・` : ''}{prelim.結果}</span>}
        </div>
      </div>
      {part !== 'confirmed' && (
        <Glass className="card" style="margin-top:10px;display:flex;gap:10px;align-items:center">
          <span class="tile t-mu"><Icon name={part === 'unentered' ? 'edit_note' : 'hourglass_empty'} /></span>
          <div style="font-size:12.5px;color:var(--mu);line-height:1.4">
            {part === 'unentered' ? '出場はまだ決まっていません。予定として入れてある状態です。' : '予選の結果待ちです。日程だけ空けてあります。'}
            {!IS_KID && <span style="display:block;color:var(--ink);margin-top:2px">{part === 'unentered' ? '「エントリー」を済にすると確定になります' : '編集から「出場」を進出決定にすると確定になります'}</span>}
          </div>
        </Glass>
      )}
      {/* 当日いちばん使う数字は受付開始の時刻。それだけ大きく出し、行き先とリンクも同じカードに収める */}
      <Glass className="daycard">
        <div class="d1">
          <span class="md">{fmtMD(c.開催日)}</span><span>{fmtDow(c.開催日)}</span>
          {d > 1 && <span class="cdn">あと{d}日</span>}
          {d === 1 && <span class="cdn">明日</span>}
          {d === 0 && <span class="cdn">今日</span>}
        </div>
        {c.集合時間
          ? <div class="meet"><span class="tm">{c.集合時間}</span><span class="lb">受付開始</span></div>
          : <div class="meet"><span class="none">時間はまだ未定</span></div>}
        {c.会場 && (
          <div class="place">
            <span class="vt"><Icon name="location_on" />{c.会場}</span>
            <a class="icnbtn mapb" href={mapUrl(c.会場)} target="_blank" rel="noopener" aria-label="地図で開く" title="地図で開く"><Icon name="location_on" fill /></a>
          </div>
        )}
        {(c.集合時間 || c.開始時間 || c.終了時間 || c.出演順) && (
          <div class="subline">
            <div><span class="lb">開始</span><span class="v">{c.開始時間 || '—'}</span></div>
            <div><span class="lb">終了</span><span class="v">{c.終了時間 || '—'}</span></div>
            <div><span class="lb">出演</span><span class="v">{c.出演順 ? <>{c.出演順}{c.総組数 ? <small>/{c.総組数}</small> : null}</> : '—'}</span></div>
          </div>
        )}
        {(c.URL || c.Instagram) && (
          <div class="linkstrip">
            {c.URL && <a class="icnbtn siteb" href={c.URL} target="_blank" rel="noopener" aria-label="大会サイト" title="大会サイト"><Icon name="public" /></a>}
            {c.Instagram && <a class="icnbtn ig" href={c.Instagram} target="_blank" rel="noopener" aria-label="Instagram" title="Instagram"><InstagramMark /></a>}
          </div>
        )}
      </Glass>

      {/* 資料。見出しは置かず、チップと末尾の＋だけ。＋は編集画面をひらく */}
      {(docs.length > 0 || !IS_KID) && (
        <div class="docs">
          {docs.map((dd) => <a class="chip" href={dd.url} target="_blank" rel="noopener"><Icon name="description" />{dd.label}</a>)}
          {!IS_KID && <button class="chip add" aria-label="資料を追加" title="資料を追加" onClick={() => openModal({ type: 'contest', contest: c })}><Icon name="add" /></button>}
        </div>
      )}

      <div class="sec">
        <SectionHead title={IS_KID ? 'もっていくもの' : 'やること'} more={IS_KID ? undefined : '追加'} onMore={() => (openModal({ type: 'task', contestId: c.ID }))} />
        <Glass className="list">
          {shown.length === 0 && <div class="empty">{IS_KID ? '持ち物の登録はありません' : 'やることはありません'}</div>}
          {shown.map((t) => <TaskRow t={t} />)}
        </Glass>
      </div>

      {c.メモ && !IS_KID && <div class="sec"><SectionHead title="メモ" /><Glass className="card" style="font-size:13px;white-space:pre-wrap">{c.メモ}</Glass></div>}
      {!IS_KID && <MoneySection contestId={c.ID} />}

      <div class="sec">
        <SectionHead title="結果" />
        <Glass className="result">
          <span class="tile t-acc"><Icon name="emoji_events" fill={!!c.結果} /></span>
          {c.結果
            ? <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                {(c.結果詳細 || c.総組数) && <b class="n" style="font-size:18px">{c.総組数 && c.結果詳細 ? `${c.総組数}組中${c.結果詳細}` : (c.結果詳細 || `${c.総組数}組`)}</b>}
                <Pill tone={resultTone(c.結果)} icon={resultIcon(c.結果)}>{c.結果}</Pill>
              </div>
            : <span style="color:var(--mu);font-size:13px">{d >= 0 ? '大会が終わったらここに出ます' : '未入力'}</span>}
        </Glass>
      </div>
    </>
  );
}

function TaskRow({ t }: { t: Task }) {
  const { icon, tile } = taskIcon(t);
  const amt = taskAmount(t);
  const dl = t.期限日 && !t.済 ? daysUntil(t.期限日, today.value) : NaN;
  // エントリーは受付が始まる前なら「開始まで◯日」を先に出す（先着順が多いので、締切より大事）
  const st = t.開始日 && !t.済 ? daysUntil(t.開始日, today.value) : NaN;
  const start = t.開始日 ? `${fmtMD(t.開始日)} ${fmtDow(t.開始日)}${t.開始時間 ? ` ${t.開始時間}` : ''} 開始` : '';
  const open = () => { if (!IS_KID) openModal({ type: 'task', contestId: t.大会ID, task: t }); };
  // チェック：お金のやることを初めて済にするときだけ「台帳に載せる？」を聞く。それ以外は即トグル
  const toggle = (e: Event) => {
    e.stopPropagation();
    if (!t.済 && MONEY_KINDS.includes(t.種別) && !t.台帳ID && amt > 0) { openModal({ type: 'task', contestId: t.大会ID, task: t, markDone: true }); return; }
    saveTasks([{ ...t, 済: !t.済 }], t.済 ? '未に戻しました' : '済にしました').catch(() => {});
  };
  return (
    <div class="row" onClick={open} role={IS_KID ? undefined : 'button'}>
      <span class={`tile ${tile}`}><Icon name={icon} /></span>
      <div class={`t${t.済 ? ' done' : ''}`}>
        {t.名前}
        {!t.済 && (amt > 0 || t.期限日 || start) && (
          // 金額・開始日・締切は省略すると何の日付か分からなくなるので折り返す
          <small class="wrap">{[amt > 0 ? taskAmountText(t) : '', start, t.期限日 ? `${fmtMD(t.期限日)} ${fmtDow(t.期限日)}まで` : ''].filter(Boolean).join(' · ')}</small>
        )}
        {t.メモ && <small>{t.メモ}</small>}
      </div>
      {/* 済はチェックで分かるのでピルは出さない（子供用はチェックが無いので出す） */}
      {t.済 ? (IS_KID ? <Pill tone="p-ok">済</Pill> : null)
        : t.当日 ? <Pill tone="p-violet">当日</Pill>
        : st >= 0 ? <Pill tone={st <= 7 ? 'p-wn' : 'p-mu'} icon={st <= 7 ? 'alarm' : undefined}>{st === 0 ? '今日から' : `開始まで${st}日`}</Pill>
        : !isNaN(dl) ? <Pill tone={dl <= 7 ? 'p-wn' : 'p-mu'} icon={dl <= 7 ? 'alarm' : undefined}>{dl < 0 ? '期限切れ' : dl === 0 ? '今日' : `あと${dl}日`}</Pill>
        : null}
      {!IS_KID && <Check on={t.済} onClick={toggle} />}
    </div>
  );
}


// この大会にかかったお金（台帳のうち、この大会に紐づいた行）
function MoneySection({ contestId }: { contestId: string }) {
  const fams = families.value;
  const rows = ledger.value.filter((l) => l.大会ID === contestId)
    .slice().sort((a, b) => (a.日付 > b.日付 ? -1 : 1));
  const spend = rows.filter((l) => l.種別 !== 'settle');
  const total = spend.reduce((s, l) => s + num(l.合計), 0);
  const byFam: Record<string, number> = {};
  fams.forEach((f) => { byFam[f] = 0; });
  spend.forEach((l) => { const o = owedOf(l); fams.forEach((f) => { byFam[f] += num(o[f]); }); });
  return (
    <div class="sec">
      <SectionHead title="この大会のお金" more="記録を追加" onMore={() => openModal({ type: 'ledger-choose', contestId })} />
      {spend.length === 0 ? (
        <Glass className="card" style="font-size:13px;color:var(--mu)">まだ記録がありません。エントリー費を「済」にするか、右上から追加できます。</Glass>
      ) : (
        <Glass className="list">
          <div class="row" style="padding:12px 0">
            <div class="t" style="font-weight:700">合計<small>{spend.length}件</small></div>
            <div class="v" style="font-size:18px">{yen(total)}</div>
          </div>
          <Split fams={fams} values={byFam} style="margin:0 0 12px" />
          {spend.map((l) => <LedgerLine l={l} />)}
        </Glass>
      )}
    </div>
  );
}

function LedgerLine({ l }: { l: Ledger }) {
  const { icon, tile } = ledgerIcon(l);
  return (
    <button class="lrow" onClick={() => openModal({ type: 'ledger-detail', ledger: l })}>
      <span class={`tile ${tile}`}><Icon name={icon} /></span>
      <span class="nm">{l.内容}</span>
      <span class="meta">
        <span class="sub">{fmtMD(l.日付)} {fmtDow(l.日付)} · {famJa(l.支払者)}が払った</span>
        <span class="rt"><span class="amt">{yen(l.合計)}</span></span>
      </span>
    </button>
  );
}
