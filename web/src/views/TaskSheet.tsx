// やることの追加・編集。お金のやることを「済」にすると台帳へ1行足せる
import { useState } from 'preact/hooks';
import { families, today, contests, ledger, saveTasks, deleteTask, saveLedger, deleteLedger } from '../store';
import { famJa, uid, yen, num, MONEY_KINDS, breakdownOf, familyAmount, taskAmount, itemsOf, goesToCalendar, payMapOf, fmtMD } from '../model';
import type { PayStatus } from '../model';
import type { Task, TaskKind, Ledger, LedgerItem, TaskBreakdown } from '../types';
import { Sheet, Field, Seg, Toggle, Icon, Glass, OnePicker, BusyLabel } from '../ui';
import { closeModal, lastPayer, rememberPayer } from '../modal';

const KINDS: { v: TaskKind; label: string; icon: string }[] = [
  { v: 'entry', label: 'エントリー', icon: 'upload' }, { v: 'music', label: '音源', icon: 'music_note' }, { v: 'backup_cd', label: '持ち物', icon: 'album' },
  { v: 'entry_fee', label: 'エントリー費', icon: 'payments' }, { v: 'view_fee', label: '観覧費', icon: 'confirmation_number' }, { v: 'other', label: 'その他', icon: 'task_alt' },
];

// 金額の入れ方。same＝みんな同じ単価（従来）／each＝家庭ごとに券種×枚数（観覧チケットなど）
type MoneyMode = 'same' | 'each';

export function TaskSheet({ contestId, task, markDone, preset }: { contestId: string; task?: Task; markDone?: boolean; preset?: Partial<Task> }) {
  const isNew = !task;
  const fams = families.value;
  const contest = contests.value.find((c) => c.ID === contestId);
  const [t, setT] = useState<Task>(task
    ? { ...task, 済: markDone ? true : task.済 }
    // 新規は「当日」が既定。ほとんどが当日持っていくものなので、日付を選ぶのは例外
    : { ID: '', 大会ID: contestId, 種別: 'other', 名前: '', 期限日: '', 当日: true, 済: false, 済日: '', 単価: '', 数量: fams.length, 台帳ID: '', メモ: '', 表示順: 99, ...preset });
  const isMoney = MONEY_KINDS.includes(t.種別);

  // 家庭ごとの内訳。初回は「大人 1枚ずつ」から始める（単価が入っていればそれを引き継ぐ）
  const [mode, setMode] = useState<MoneyMode>(breakdownOf(t) ? 'each' : 'same');
  const [bk, setBk] = useState<TaskBreakdown>(breakdownOf(t) || {
    types: [{ label: '大人', price: num(t.単価) }],
    qty: Object.fromEntries(fams.map((f) => [f, { 大人: 1 }])),
  });
  // すでに台帳に載っている行（あれば）。編集で内容が変わったら、この行を書き直す
  const linked = t.台帳ID ? ledger.value.find((l) => l.ID === t.台帳ID) : undefined;
  const linkedItems = linked ? itemsOf(linked) : [];
  // 台帳ID はあるのに行が無い（台帳の側で消された）
  const orphan = !!t.台帳ID && !linked;
  const [relog, setRelog] = useState(false);

  // 家庭ごとの払い方。内訳JSON の pay があればそれ。無ければ：台帳に載っている家庭＝立て替え、載っていない家庭＝自分で払った／
  // 済なのに台帳に無い（以前の「載せない」）＝全員 自分で払った／それ以外（はじめて済にする）＝全員 立て替え
  const [pay, setPay] = useState<Record<string, PayStatus>>(() => {
    const m = task ? payMapOf(task) : null;
    return Object.fromEntries(fams.map((f) => {
      if (m) return [f, m[f] || 'tate'];
      if (linked) return [f, linkedItems.some((i) => i.targets.includes(f)) ? 'tate' : (breakdownOf(task!) && familyAmount(task!, f) <= 0 ? 'none' : 'self')];
      if (task?.済 && !task.台帳ID) return [f, 'self'];
      return [f, 'tate'];
    }));
  });
  const payStored = Object.fromEntries(fams.filter((f) => pay[f] && pay[f] !== 'tate').map((f) => [f, pay[f] as 'self' | 'none']));
  const hasPay = Object.keys(payStored).length > 0;
  // 計算に使う「いまの形」。each なら内訳を持ち、単価×数量は空にする（二重に持たない）。
  // みんな同じでも、払い方に「自分で払った／払わない」があれば types:[] の内訳JSON に pay だけ持つ（子供用には元から出ない＝単価があるため）
  const eff: Task = mode === 'each'
    ? { ...t, 内訳JSON: hasPay ? { ...bk, pay: payStored } : { types: bk.types, qty: bk.qty }, 単価: '', 数量: '' }
    : { ...t, 内訳JSON: hasPay ? { types: [], qty: {}, pay: payStored } : '' };
  const amount = taskAmount(eff);

  const [payer, setPayer] = useState(linked?.支払者 || lastPayer('Rinka'));
  // 台帳の行の日付＝払った日。初期値は 済日、無ければ今日（以前は済にした日＝今日で入っていた）
  const [payDate, setPayDate] = useState(linked?.日付 || t.済日 || today.value);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Task, v: unknown) => setT({ ...t, [k]: v } as Task);
  const canSave = t.名前.trim().length > 0;

  // ---- 内訳の編集 ----
  const setType = (i: number, patch: Partial<{ label: string; price: number }>) => {
    const types = bk.types.map((ty, j) => (j === i ? { ...ty, ...patch } : ty));
    let qty = bk.qty;
    // 券種の名前を変えたら、枚数の入れ物も付け替える
    if (patch.label !== undefined && patch.label !== bk.types[i].label) {
      const from = bk.types[i].label, to = patch.label;
      qty = Object.fromEntries(Object.entries(bk.qty).map(([f, q]) => {
        const nq = { ...q }; if (from in nq) { nq[to] = nq[from]; delete nq[from]; } return [f, nq];
      }));
    }
    setBk({ types, qty });
  };
  const addType = () => {
    const label = bk.types.some((ty) => ty.label === '子供') ? `券種${bk.types.length + 1}` : '子供';
    setBk({ types: [...bk.types, { label, price: 0 }], qty: bk.qty });
  };
  const removeType = (i: number) => {
    const gone = bk.types[i].label;
    const qty = Object.fromEntries(Object.entries(bk.qty).map(([f, q]) => { const nq = { ...q }; delete nq[gone]; return [f, nq]; }));
    setBk({ types: bk.types.filter((_, j) => j !== i), qty });
  };
  const setQty = (f: string, label: string, v: number) =>
    setBk({ ...bk, qty: { ...bk.qty, [f]: { ...(bk.qty[f] || {}), [label]: Math.max(0, v || 0) } } });

  // 台帳の明細：立て替えの家庭ごとに1行。内訳があれば「大人×2・子供×1」を行に書き、金額はその家庭ぶん
  const famAmt = (f: string) => (mode === 'each' ? familyAmount(eff, f) : num(t.単価));
  const buildItems = (): LedgerItem[] => fams.filter((f) => pay[f] === 'tate' && famAmt(f) > 0).map((f) => {
    if (mode !== 'each') return { label: `${t.名前}（${famJa(f)}）`, amount: num(t.単価), targets: [f] };
    const q = bk.qty[f] || {};
    const parts = bk.types.filter((ty) => num(q[ty.label]) > 0).map((ty) => `${ty.label}×${q[ty.label]}`).join('・');
    return { label: `${t.名前} ${parts}（${famJa(f)}）`, amount: famAmt(f), targets: [f] };
  });
  const newItems = isMoney ? buildItems() : [];
  const newTotal = newItems.reduce((s, i) => s + i.amount, 0);
  // 台帳との関係：書き直す／消す（全員 自分で払った・払わない）／新しく載せる
  const showPay = isMoney && (eff.済 || !!linked);
  const willDelete = isMoney && !!linked && eff.済 && newItems.length === 0;
  const willUpdate = isMoney && !!linked && newItems.length > 0
    && (JSON.stringify(linkedItems) !== JSON.stringify(newItems) || linked.支払者 !== payer || linked.日付 !== payDate);
  const willLog = isMoney && eff.済 && !linked && (!orphan || relog) && newItems.length > 0;

  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    try {
      const next: Task = { ...eff, ID: t.ID || uid('t') };
      if (willDelete && linked) {
        // 全員が自分で払った・払わない → 台帳には載せない。載っていた行は消す
        await deleteLedger(linked.ID);
        next.台帳ID = '';
      } else if (willUpdate && linked) {
        // すでに台帳に載っている → 同じ行を今の内容で上書き（ID と作成日時はそのまま＝精算の区切りが動かない。合計と負担はサーバーが再計算）
        rememberPayer(payer);
        await saveLedger({ ...linked, 明細JSON: newItems, 支払者: payer, 日付: payDate });
      } else if (willLog) {
        const l: Ledger = {
          ID: uid('l'), 日付: payDate, 内容: `${contest?.コンテスト名 || ''} ${t.名前}`.trim(), 種別: 'fee', 合計: 0, 支払者: payer, 大会ID: contestId,
          明細JSON: newItems, 負担JSON: {}, 車JSON: '', メモ: '', 作成日時: '',
        };
        rememberPayer(payer);
        const saved = await saveLedger(l);
        next.台帳ID = saved.ID;
      }
      await saveTasks([next], willDelete ? '保存しました（支払いの記録を消しました）' : willUpdate ? '保存しました（支払いの記録も直しました）' : willLog ? '保存しました（支払いを記録しました）' : '保存しました');
      closeModal();
    } catch { /* トースト済み */ } finally { setBusy(false); }
  }
  async function remove() {
    if (!task || !confirm(`「${task.名前}」を削除しますか？`)) return;
    setBusy(true);
    try { await deleteTask(task.ID); closeModal(); } catch { /* */ } finally { setBusy(false); }
  }

  return (
    <Sheet title={isNew ? 'やることを追加' : 'やることを編集'} onClose={closeModal}
      right={!isNew ? <button class="cancel right danger" aria-busy={busy} disabled={busy} onClick={remove}>{busy ? '削除中…' : '削除'}</button> : undefined}
      footer={<button class={`save${busy ? ' busy' : ''}`} aria-busy={busy} disabled={!canSave || busy} onClick={save}><BusyLabel busy={busy}><Icon name="check" />{willDelete ? '保存して支払いの記録を消す' : willUpdate ? '保存して支払いの記録も直す' : willLog ? '保存して支払いを記録' : '保存する'}</BusyLabel></button>}>
      <Glass className="fgrp">
        {isNew && (
          <div class="fld"><span class="lb">種類</span><div class="chips">
            {KINDS.map((k) => <button type="button" class={`chip${t.種別 === k.v ? ' on' : ''}`} onClick={() => setT({ ...t, 種別: k.v, 名前: t.名前 || (k.v === 'other' ? '' : k.label) })}><Icon name={k.icon} />{k.label}</button>)}
          </div></div>
        )}
        <Field label="名前"><input value={t.名前} placeholder={t.種別 === 'backup_cd' ? '音源CD 持参' : '例：観覧費 事前振込'} onInput={(e) => set('名前', (e.target as HTMLInputElement).value)} /></Field>
        {t.種別 === 'entry' && (
          <Field label="開始日">
            {/* 受付開始の日と時刻。先着順が多いので時刻も入れられる（無ければ終日の予定） */}
            <div class="when">
              <input type="date" value={t.開始日 || ''} onInput={(e) => set('開始日', (e.target as HTMLInputElement).value)} />
              {t.開始日 && <input type="time" value={t.開始時間 || ''} onInput={(e) => set('開始時間', (e.target as HTMLInputElement).value)} />}
            </div>
          </Field>
        )}
        <Field label={t.種別 === 'entry' ? '締切' : 'いつまで'}>
          {/* 日付の入力欄は「日付」を選んだときだけ出す。普段は当日なので、欄があるだけ狭くなる */}
          <div class="due">
            <Seg small options={[{ v: 'today', label: '当日' }, { v: 'date', label: '日付' }]} value={t.当日 ? 'today' : 'date'} onChange={(v) => set('当日', v === 'today')} />
            {!t.当日 && <input type="date" value={t.期限日} onInput={(e) => set('期限日', (e.target as HTMLInputElement).value)} />}
          </div>
        </Field>
        {isMoney && (
          <>
            <Field label="金額">
              <Seg small options={[{ v: 'same', label: 'みんな同じ' }, { v: 'each', label: '家庭ごと' }]} value={mode} onChange={setMode} />
            </Field>
            {mode === 'same' ? (
              <Field label="">
                <input class="n" type="number" inputMode="numeric" value={String(t.単価 || '')} placeholder="1人あたり" onInput={(e) => set('単価', (e.target as HTMLInputElement).value)} />
                <span class="unit">×</span>
                <input class="n" type="number" inputMode="numeric" value={String(t.数量 || '')} style="flex:0 0 56px" onInput={(e) => set('数量', (e.target as HTMLInputElement).value)} />
                <span class="unit">= {yen(amount)}</span>
              </Field>
            ) : (
              <>
                {/* 券種：大人 3,000／子供 1,500 のように、値段の違う券を並べる */}
                <div class="fld bkf">
                  <div class="bkhd"><span class="lb">券種</span><button type="button" class="more" onClick={addType}><Icon name="add" />券種を足す</button></div>
                  {bk.types.map((ty, i) => (
                    <div class="bkrow">
                      <input value={ty.label} placeholder="大人" onInput={(e) => setType(i, { label: (e.target as HTMLInputElement).value })} />
                      <span class="unit">¥</span>
                      <input class="n" type="number" inputMode="numeric" value={ty.price ? String(ty.price) : ''} placeholder="0" onInput={(e) => setType(i, { price: num((e.target as HTMLInputElement).value) })} />
                      {bk.types.length > 1 && <button type="button" class="icnbtn xs" aria-label="この券種を消す" onClick={() => removeType(i)}><Icon name="close" /></button>}
                    </div>
                  ))}
                </div>
                {/* 枚数：家庭 × 券種 */}
                <div class="fld bkf">
                  <span class="lb">枚数</span>
                  <div class="bktw">
                    <table class="bkt">
                      <thead><tr><th></th>{bk.types.map((ty) => <th>{ty.label || '—'}</th>)}<th class="sub">小計</th></tr></thead>
                      <tbody>
                        {fams.map((f) => (
                          <tr>
                            <td class="fam">{famJa(f)}</td>
                            {bk.types.map((ty) => (
                              <td><input class="n" type="number" inputMode="numeric" min="0" value={String(num((bk.qty[f] || {})[ty.label]) || '')} placeholder="0"
                                onInput={(e) => setQty(f, ty.label, num((e.target as HTMLInputElement).value))} /></td>
                            ))}
                            <td class="sub n">{yen(familyAmount(eff, f))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div class="fld"><span class="lb">合計</span><div class="in"><b class="n" style="font-size:16px">{yen(amount)}</b></div></div>
              </>
            )}
          </>
        )}
        <Field label="メモ"><input value={t.メモ} onInput={(e) => set('メモ', (e.target as HTMLInputElement).value)} placeholder="振込先など" /></Field>
      </Glass>
      {goesToCalendar(t) && (
        <div class="hint"><Icon name="event" /><span>{t.種別 === 'entry' ? '開始日' : '期限'}はGoogleカレンダーにも入ります（緑＝バジル）。済にすると消えます</span></div>
      )}
      <Glass className="fgrp" style="margin-top:10px">
        <div class="fld"><span class="lb" style="width:auto;flex:1;color:var(--ink);font-weight:600">済にする</span><Toggle on={t.済} onChange={(v) => set('済', v)} /></div>
      </Glass>
      {orphan && isMoney && !relog && (
        <Glass style="margin-top:10px;padding:12px 16px">
          <div style="font-size:12.5px;line-height:1.6">支払いの記録が消えています。このやることのお金は、いま残高に入っていません。</div>
          <button type="button" class="btn" style="margin-top:8px" onClick={() => { setRelog(true); setT({ ...t, 済: true }); }}><Icon name="replay" />もう一度載せる</button>
        </Glass>
      )}
      {showPay && (!orphan || relog) && (
        <Glass className="paybox" style="margin-top:10px;padding:12px 16px">
          <div class="kicker" style="margin-bottom:6px">{linked ? 'いまの支払いの記録' : '支払いの記録に入れる'}</div>
          {linked && (
            <div style="font-size:12.5px;line-height:1.6;margin-bottom:6px;overflow-wrap:anywhere">
              {linked.内容}<br />
              <span style="color:var(--mu)">いま {yen(num(linked.合計))}（{famJa(linked.支払者)}が立て替え・{fmtMD(linked.日付)}）</span>
              {willUpdate && <> → <b class="n">{yen(newTotal)}</b> に書き直します</>}
              {willDelete && <> → <b>支払いの記録から消します</b>（全員が自分で払った・払わない）</>}
              {!willUpdate && !willDelete && <span style="color:var(--mu)">（変更なし）</span>}
            </div>
          )}
          <div class="fld" style="border-top:0;padding-top:4px"><span class="lb wide">立て替えた人</span><OnePicker fams={fams} value={payer} onChange={setPayer} /></div>
          <div class="fld"><span class="lb">払った日</span><div class="in"><input type="date" value={payDate} onInput={(e) => setPayDate((e.target as HTMLInputElement).value)} /></div></div>
          <div class="fld bkf"><span class="lb">家庭ごと</span>
            {fams.map((f) => (
              <div class="payrow">
                <div class="payhd"><b>{famJa(f)}</b><span class="n">{famAmt(f) > 0 ? yen(famAmt(f)) : mode === 'each' ? '0枚' : ''}</span></div>
                <Seg small options={[{ v: 'tate', label: `${famJa(payer)}が立て替え` }, { v: 'self', label: '自分で払った' }, { v: 'none', label: '払わない' }]}
                  value={pay[f]} onChange={(v) => setPay({ ...pay, [f]: v })} />
              </div>
            ))}
          </div>
          <div class="hint" style="margin:6px 0 0"><Icon name="info" /><span>
            {newItems.length
              ? `記録に入るのは ${newItems.map((i) => `${famJa(i.targets[0])} ${yen(i.amount)}`).join('・')}（合計 ${yen(newTotal)}）。「自分で払った」「払わない」の家庭は入りません`
              : '全員が「自分で払った」か「払わない」なので、支払いの記録には入れません'}
          </span></div>
        </Glass>
      )}
    </Sheet>
  );
}
