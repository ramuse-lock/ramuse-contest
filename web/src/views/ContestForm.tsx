// 大会の追加（2ステップ：基本と当日 → やることテンプレ）／編集（やることもここから触れる）
import { useState } from 'preact/hooks';
import { families, today, tasks, saveContest, saveTasks, deleteContest } from '../store';
import { docsOf, uid, yen, tasksOf, taskIcon, taskAmount, fmtMD, taskAmountText, taskDateShort, parseResult, composeResult } from '../model';
import type { ResultLevel } from '../model';
import type { Contest, Task, TaskKind } from '../types';
import { Sheet, Field, Seg, Toggle, Icon, Glass, Pill, SectionHead, BusyLabel } from '../ui';
import { closeModal, openModal } from '../modal';
import { go } from '../router';

type Tpl = {
  entry: boolean; entryStart: string; entryStartTime: string; entryDl: string;
  music: '事前提出' | '当日CD' | '不要'; musicDl: string; backup: boolean;
  fee: string; feeMode: '事前' | '当日'; feeDl: string;
  view: string; viewMode: '事前' | '当日' | '不要'; viewDl: string;
};

const blank = (): Contest => ({
  ID: '', コンテスト名: '', 開催日: '', 会場: '', 部門: '小学生部門', ラウンド: '単発', シリーズ名: '', 決勝ステータス: '',
  集合時間: '', 開始時間: '', 終了時間: '', 出演順: '', 総組数: '', URL: '', Instagram: '', 資料JSON: [], 結果: '', 結果詳細: '', キャンセル: false, メモ: '', 更新日時: '',
});

// あとから足すことが多い項目。編集画面のショートカット
const QUICK: { kind: TaskKind; label: string; icon: string; money?: boolean; today?: boolean }[] = [
  { kind: 'entry', label: 'エントリー', icon: 'upload' },
  { kind: 'entry_fee', label: 'エントリー費', icon: 'payments', money: true },
  { kind: 'view_fee', label: '観覧費', icon: 'confirmation_number', money: true },
  { kind: 'music', label: '音源 事前提出', icon: 'music_note' },
  { kind: 'backup_cd', label: '音源CD 持参', icon: 'album', today: true },
];

export function ContestForm({ contest }: { contest?: Contest }) {
  const isNew = !contest;
  const [c, setC] = useState<Contest>(contest ? { ...contest } : blank());
  const [docs, setDocs] = useState(contest ? docsOf(contest) : []);
  const [step, setStep] = useState<1 | 2>(1);
  const [tpl, setTpl] = useState<Tpl>({ entry: true, entryStart: '', entryStartTime: '', entryDl: '', music: '当日CD', musicDl: '', backup: false, fee: '', feeMode: '当日', feeDl: '', view: '', viewMode: '不要', viewDl: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Contest, v: unknown) => setC({ ...c, [k]: v } as Contest);
  // 結果はシートの `結果` 1列に「段＋予選通過」を書く（model.ts の composeResult）。古い値はそのまま読める
  const res = parseResult(c.結果);
  const setResult = (level: ResultLevel, passed: boolean) => set('結果', composeResult(level, passed));
  // 結果は当日の夜に入れることが多いので、開催日の当日から結果の欄を出す
  const isPast = !!c.開催日 && c.開催日 <= today.value;
  const canSave = c.コンテスト名.trim().length > 0 && !!c.開催日;
  const myTasks = contest ? tasksOf(tasks.value, contest.ID) : [];
  const previewTasks = buildTasks('preview', tpl, families.value.length);

  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    try {
      const saved = await saveContest({ ...c, 資料JSON: docs.filter((d) => d.url), 出演順: c.出演順 || '', 総組数: c.総組数 || '' });
      if (isNew) {
        const ts = buildTasks(saved.ID, tpl, families.value.length);
        if (ts.length) await saveTasks(ts);
      }
      closeModal();
      if (isNew) go(`/contest/${encodeURIComponent(saved.ID)}`);
    } catch { /* トースト済み */ } finally { setBusy(false); }
  }
  async function remove() {
    if (!contest) return;
    const name = contest.コンテスト名;
    if (!confirm(`「${name}」を削除します。\nやること${myTasks.length}件も消えます（支払いの記録は残ります）。\n元に戻せません。よろしいですか？`)) return;
    if (!confirm(`本当に削除しますか？\n${fmtMD(contest.開催日)} ${name}`)) return;
    setBusy(true);
    try { await deleteContest(contest.ID); closeModal(); go('/contests'); } catch { /* */ } finally { setBusy(false); }
  }

  const footer = step === 1
    ? (isNew
      ? <button class="save" disabled={!canSave} onClick={() => setStep(2)}>次へ：やること<Icon name="arrow_forward" /></button>
      : <button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={!canSave || busy} onClick={save}><BusyLabel busy={busy}><Icon name="check" />保存する</BusyLabel></button>)
    : <><button class="save sub" disabled={busy} onClick={() => setStep(1)}><Icon name="arrow_back_ios_new" /></button><button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={busy} onClick={save}><BusyLabel busy={busy}><Icon name="check" />保存する</BusyLabel></button></>;

  return (
    <Sheet title={isNew ? '大会を追加' : '大会を編集'} onClose={closeModal} footer={footer}
      right={!isNew ? <button class="cancel right danger" aria-busy={busy} disabled={busy} onClick={remove}>{busy ? '削除中…' : '削除'}</button> : undefined}>
      {isNew && <div class="step"><b class={step === 1 ? '' : 'off'}>1</b>基本と当日 <span style="opacity:.5">→</span> <b class={step === 2 ? '' : 'off'}>2</b>やること</div>}
      {step === 1 ? (
        <>
          <Glass className="fgrp">
            <Field label="大会名"><input value={c.コンテスト名} onInput={(e) => set('コンテスト名', (e.target as HTMLInputElement).value)} placeholder="THE ROOKIES 2026 …" /></Field>
            <Field label="日付"><input type="date" value={c.開催日} onInput={(e) => set('開催日', (e.target as HTMLInputElement).value)} /></Field>
            <Field label="会場"><input value={c.会場} onInput={(e) => set('会場', (e.target as HTMLInputElement).value)} placeholder="名東文化小劇場" /></Field>
            <Field label="部門"><input value={c.部門} onInput={(e) => set('部門', (e.target as HTMLInputElement).value)} /></Field>
            <Field label="種別"><Seg small options={[{ v: '単発', label: '単発' }, { v: '予選', label: '予選' }, { v: '決勝', label: '決勝' }]} value={c.ラウンド || '単発'} onChange={(v) => set('ラウンド', v)} /></Field>
            {c.ラウンド !== '単発' && <Field label="シリーズ"><input value={c.シリーズ名} onInput={(e) => set('シリーズ名', (e.target as HTMLInputElement).value)} placeholder="予選と決勝を同じ名前で紐づけ" /></Field>}
            {c.ラウンド === '決勝' && <Field label="出場"><Seg small options={[{ v: '進出未定', label: 'まだ未定' }, { v: '進出決定', label: '進出決定' }]} value={(c.決勝ステータス || '進出未定') as '進出未定' | '進出決定'} onChange={(v) => set('決勝ステータス', v)} /></Field>}
          </Glass>
          <div class="sec"><div class="kicker" style="padding:0 2px 6px">当日</div>
            <Glass className="fgrp">
              {/* 時刻は1行に2つ入れると折り返して、ラベルがどちらに掛かるのか分からなくなる。1つずつ置く */}
              <Field label="受付開始"><input type="time" value={c.集合時間} onInput={(e) => set('集合時間', (e.target as HTMLInputElement).value)} /></Field>
              <Field label="開始"><input type="time" value={c.開始時間} onInput={(e) => set('開始時間', (e.target as HTMLInputElement).value)} /></Field>
              <Field label="終了"><input type="time" value={c.終了時間} onInput={(e) => set('終了時間', (e.target as HTMLInputElement).value)} /></Field>
              <Field label="出演順"><input class="n" type="number" inputMode="numeric" value={String(c.出演順 || '')} onInput={(e) => set('出演順', (e.target as HTMLInputElement).value)} placeholder="—" /><span class="unit">番 ／</span><input class="n" type="number" inputMode="numeric" value={String(c.総組数 || '')} onInput={(e) => set('総組数', (e.target as HTMLInputElement).value)} placeholder="—" /><span class="unit">組</span></Field>
              <Field label="大会サイト"><input type="url" value={c.URL} onInput={(e) => set('URL', (e.target as HTMLInputElement).value)} placeholder="https://" /></Field>
              <Field label="Instagram"><input type="url" value={c.Instagram || ''} onInput={(e) => set('Instagram', (e.target as HTMLInputElement).value)} placeholder="https://www.instagram.com/..." /></Field>
            </Glass>
          </div>

          {!isNew && contest && (
            <div class="sec">
              <SectionHead title={`やること · ${myTasks.length}`} more="追加" onMore={() => openModal({ type: 'task', contestId: contest.ID })} />
              <Glass className="list">
                {myTasks.map((t) => <TaskLine t={t} contestId={contest.ID} />)}
                {myTasks.length === 0 && <div class="empty">まだありません</div>}
              </Glass>
              <div class="chips" style="margin-top:8px">
                {QUICK.filter((q) => !myTasks.some((t) => t.種別 === q.kind)).map((q) => (
                  <button class="chip" onClick={() => openModal({ type: 'task', contestId: contest.ID, preset: { 種別: q.kind, 名前: q.label, 当日: !!q.today, 数量: q.money ? families.value.length : '' } })}>
                    <Icon name="add" />{q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(isPast || c.結果) && (
            <div class="sec"><div class="kicker" style="padding:0 2px 6px">結果</div>
              <Glass className="fgrp">
                {/* 段（出場のみ／入賞／優勝）と予選通過を別々に選ぶ。1位で通過＝優勝＋予選通過（2026-12-14 社長）。
                    予選通過は入賞を含むので、通過を入れると「出場のみ」は入賞に上がり、「出場のみ」を選ぶと通過は外れる */}
                <Field label="結果">
                  <Seg small options={[{ v: '出場のみ', label: '出場のみ' }, { v: '入賞', label: '入賞' }, { v: '優勝', label: '優勝' }]}
                    value={res.level as Exclude<ResultLevel, ''>}
                    onChange={(v) => v === res.level && !res.passed ? set('結果', '') : setResult(v, v === '出場のみ' ? false : res.passed)} />
                </Field>
                {(c.ラウンド === '予選' || res.passed) && (
                  <Field label="予選通過">
                    <Toggle on={res.passed} onChange={(on) => setResult(on && (res.level === '' || res.level === '出場のみ') ? '入賞' : res.level, on)} />
                  </Field>
                )}
                <Field label="順位など"><input value={c.結果詳細} onInput={(e) => set('結果詳細', (e.target as HTMLInputElement).value)} placeholder="5位" /></Field>
              </Glass>
            </div>
          )}
          <div class="sec"><div class="sec-hd"><span class="kicker">資料</span><button class="more" onClick={() => setDocs([...docs, { label: '', url: '' }])}><Icon name="add" />追加</button></div>
            <Glass className="fgrp">
              {docs.length === 0 && <div class="empty" style="padding:12px">要項・スケジュール・出演順などのリンク</div>}
              {docs.map((d, i) => (
                <div class="fld">
                  <input style="flex:0 0 96px" value={d.label} placeholder="名前" onInput={(e) => setDocs(docs.map((x, j) => j === i ? { ...x, label: (e.target as HTMLInputElement).value } : x))} />
                  <input type="url" value={d.url} placeholder="https://" onInput={(e) => setDocs(docs.map((x, j) => j === i ? { ...x, url: (e.target as HTMLInputElement).value } : x))} />
                  <button onClick={() => setDocs(docs.filter((_, j) => j !== i))} aria-label="削除"><Icon name="close" style="color:var(--mu2)" /></button>
                </div>
              ))}
            </Glass>
          </div>
          <div class="sec"><Glass className="fgrp">
            <Field label="メモ"><textarea value={c.メモ} onInput={(e) => set('メモ', (e.target as HTMLTextAreaElement).value)} /></Field>
            {!isNew && <Field label="キャンセル"><Toggle on={!!c.キャンセル} onChange={(v) => set('キャンセル', v)} /><span class="unit">中止・不参加になった</span></Field>}
          </Glass></div>
        </>
      ) : (
        <>
          <Glass className="fgrp">
            <div class="tpl">
              <span class="tile t-blue"><Icon name="upload" /></span>
              <div class="tt">エントリー<small>開始日はカレンダーにも入ります</small></div>
              <div class="tpl-ctl"><Toggle on={tpl.entry} onChange={(v) => setTpl({ ...tpl, entry: v })} /></div>
            </div>
            {tpl.entry && (
              <>
                <div class="tpl sub"><div class="tt light">開始日<small>時刻もあれば</small></div><div class="tpl-ctl when">
                  <input type="date" value={tpl.entryStart} onInput={(e) => setTpl({ ...tpl, entryStart: (e.target as HTMLInputElement).value })} />
                  {tpl.entryStart && <input type="time" value={tpl.entryStartTime} onInput={(e) => setTpl({ ...tpl, entryStartTime: (e.target as HTMLInputElement).value })} />}
                </div></div>
                <div class="tpl sub"><div class="tt light">締切<small>あれば</small></div><div class="tpl-ctl"><input type="date" value={tpl.entryDl} onInput={(e) => setTpl({ ...tpl, entryDl: (e.target as HTMLInputElement).value })} /></div></div>
              </>
            )}
            <div class="tpl">
              <span class="tile t-blue"><Icon name="music_note" /></span>
              <div class="tt">音源</div>
              <div class="tpl-ctl"><Seg small options={[{ v: '事前提出', label: '事前提出' }, { v: '当日CD', label: 'CD持参' }, { v: '不要', label: '不要' }]} value={tpl.music} onChange={(v) => setTpl({ ...tpl, music: v })} /></div>
            </div>
            {tpl.music === '事前提出' && (
              <div class="tpl sub"><div class="tt light">提出期限<small>カレンダーにも入ります</small></div><div class="tpl-ctl"><input type="date" value={tpl.musicDl} onInput={(e) => setTpl({ ...tpl, musicDl: (e.target as HTMLInputElement).value })} /></div></div>
            )}
            {tpl.music !== '不要' && (
              <div class="tpl sub"><div class="tt light">{tpl.music === '事前提出' ? '予備CDも当日持参' : '予備データも持参'}<small>「当日」のやることになる</small></div><div class="tpl-ctl"><Toggle on={tpl.backup} onChange={(v) => setTpl({ ...tpl, backup: v })} /></div></div>
            )}
            <div class="tpl">
              <span class="tile t-green"><Icon name="payments" /></span>
              <div class="tt">エントリー費<small>1人あたり</small></div>
              <div class="tpl-ctl"><span class="yen">¥</span><input class="amt-in" type="number" inputMode="numeric" placeholder="0" value={tpl.fee} onInput={(e) => setTpl({ ...tpl, fee: (e.target as HTMLInputElement).value })} /><Seg small options={[{ v: '事前', label: '事前' }, { v: '当日', label: '当日' }]} value={tpl.feeMode} onChange={(v) => setTpl({ ...tpl, feeMode: v })} /></div>
            </div>
            {tpl.fee && tpl.feeMode === '事前' && (
              <div class="tpl sub"><div class="tt light">振込期限</div><div class="tpl-ctl"><input type="date" value={tpl.feeDl} onInput={(e) => setTpl({ ...tpl, feeDl: (e.target as HTMLInputElement).value })} /></div></div>
            )}
            <div class="tpl">
              <span class="tile t-green"><Icon name="confirmation_number" /></span>
              <div class="tt">観覧費<small>大人 1人あたり</small></div>
              <div class="tpl-ctl"><span class="yen">¥</span><input class="amt-in" type="number" inputMode="numeric" placeholder="0" value={tpl.view} onInput={(e) => setTpl({ ...tpl, view: (e.target as HTMLInputElement).value, viewMode: tpl.viewMode === '不要' ? '当日' : tpl.viewMode })} /><Seg small options={[{ v: '事前', label: '事前' }, { v: '当日', label: '当日' }, { v: '不要', label: '不要' }]} value={tpl.viewMode} onChange={(v) => setTpl({ ...tpl, viewMode: v })} /></div>
            </div>
            {tpl.view && tpl.viewMode === '事前' && (
              <div class="tpl sub"><div class="tt light">申込・振込期限<small>カレンダーにも入ります</small></div><div class="tpl-ctl"><input type="date" value={tpl.viewDl} onInput={(e) => setTpl({ ...tpl, viewDl: (e.target as HTMLInputElement).value })} /></div></div>
            )}
          </Glass>
          <div class="sec"><div class="kicker" style="padding:0 2px 6px">できるやること · {previewTasks.length}</div>
            <Glass className="list">
              {previewTasks.map((t) => (
                <div class="row"><span class={`tile ${taskIcon(t).tile}`}><Icon name={taskIcon(t).icon} /></span>
                  <div class="t">{t.名前}{t.単価 ? <small>{yen(t.単価)} × {t.数量}</small> : null}</div>
                  <Pill tone={t.当日 ? 'p-violet' : 'p-mu'}>{t.当日 ? '当日' : (taskDateShort(t) || '期限なし')}</Pill></div>
              ))}
              {previewTasks.length === 0 && <div class="empty">やることなし。あとから編集画面で追加できます</div>}
            </Glass>
          </div>
        </>
      )}
    </Sheet>
  );
}

function TaskLine({ t, contestId }: { t: Task; contestId: string }) {
  const { icon, tile } = taskIcon(t);
  const amt = taskAmount(t);
  return (
    <button class="row" onClick={() => openModal({ type: 'task', contestId, task: t })}>
      <span class={`tile ${tile}`}><Icon name={icon} /></span>
      <div class={`t${t.済 ? ' done' : ''}`}>{t.名前}{amt > 0 && <small>{taskAmountText(t)}</small>}</div>
      {t.済 ? <Pill tone="p-ok">済</Pill> : t.当日 ? <Pill tone="p-violet">当日</Pill> : <Pill tone="p-mu">{taskDateShort(t) || '期限なし'}</Pill>}
      <Icon name="chevron_right" style="color:var(--mu2)" />
    </button>
  );
}

export function buildTasks(contestId: string, t: Tpl, famCount: number): Task[] {
  const out: Task[] = [];
  let order = 0;
  const push = (kind: TaskKind, name: string, opts: { today?: boolean; dl?: string; unit?: string; qty?: number; start?: string; startTime?: string }) =>
    out.push({ ID: uid('t'), 大会ID: contestId, 種別: kind, 名前: name, 期限日: opts.today ? '' : (opts.dl || ''), 当日: !!opts.today, 済: false, 済日: '', 単価: opts.unit || '', 数量: opts.qty || '', 台帳ID: '', メモ: '', 表示順: ++order, 開始日: opts.start || '', 開始時間: opts.start ? (opts.startTime || '') : '' });
  if (t.entry) push('entry', 'エントリー', { dl: t.entryDl, start: t.entryStart, startTime: t.entryStartTime });
  if (t.music === '事前提出') { push('music', '音源 事前提出', { dl: t.musicDl }); if (t.backup) push('backup_cd', '予備CD 持参', { today: true }); }
  if (t.music === '当日CD') { push('backup_cd', '音源CD 持参', { today: true }); if (t.backup) push('backup_cd', '予備データ 持参', { today: true }); }
  if (t.fee) push('entry_fee', t.feeMode === '当日' ? 'エントリー費 持参' : 'エントリー費 振込', { today: t.feeMode === '当日', dl: t.feeDl, unit: t.fee, qty: famCount });
  if (t.view && t.viewMode !== '不要') push('view_fee', t.viewMode === '当日' ? '観覧費 現金' : '観覧費 事前振込', { today: t.viewMode === '当日', dl: t.viewDl, unit: t.view, qty: famCount });
  return out;
}
