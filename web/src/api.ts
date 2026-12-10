// GAS 公開API との通信。
// 本命は fetch（CORS が * で開いている）。fetch が使えない環境のために JSONP（script注入）を残す。
//
// なぜ fetch を本命にしたか：
//   script 注入は Google のログインCookieを一緒に送るため、端末が Google にログインしていると
//   アカウント選択画面（HTML）へ飛ばされ、JSONPのコールバックが永久に来ない＝タイムアウトになる。
//   fetch なら credentials:'omit' でCookieを送らないので、誰の端末でも匿名アクセスとして通る。
import { signal } from '@preact/signals';
import type { Bundle, CalEvent } from './types';

export const EXEC_URL =
  'https://script.google.com/macros/s/AKfycbyvrQn4MX-Njz2HITaWAsddhHRdQA7zmw57F0PQe9WbvtlZFP1SA3FPYSqw5REfyuu-/exec';

declare const __APP_MODE__: 'adult' | 'kid';
export const APP_MODE: 'adult' | 'kid' = typeof __APP_MODE__ !== 'undefined' ? __APP_MODE__ : 'adult';
export const IS_KID = APP_MODE === 'kid';

// GASは初回起動（コールドスタート）に時間がかかる。モバイル回線だと25秒では足りないことがある
const TIMEOUT_MS = 45000;

type Params = Record<string, string | number>;

function qs(params: Params): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

async function viaFetch<T>(params: Params, timeoutMs: number): Promise<T> {
  const ac = new AbortController();
  const timer = window.setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${EXEC_URL}?${qs(params)}`, {
      method: 'GET', credentials: 'omit', redirect: 'follow', signal: ac.signal,
    });
    if (!res.ok) throw new Error(`サーバー応答 ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

let seq = 0;
function viaJsonp<T>(params: Params, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const cb = `_rmj${++seq}_${Date.now().toString(36)}`;
    const script = document.createElement('script');
    const w = window as unknown as Record<string, unknown>;
    const timer = window.setTimeout(() => { cleanup(); reject(new Error('応答がありません')); }, timeoutMs);
    function cleanup() {
      window.clearTimeout(timer);
      delete w[cb];
      script.remove();
    }
    w[cb] = (data: T) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error('接続できません')); };
    script.src = `${EXEC_URL}?${qs(params)}&callback=${cb}`;
    document.head.appendChild(script);
  });
}

// fetch を試し、ダメなら JSONP に落とす。どちらも生の応答をそのまま返す（error判定は呼び出し側）
export async function call<T>(params: Params): Promise<T> {
  try {
    return await viaFetch<T>(params, TIMEOUT_MS);
  } catch (e) {
    const reason = describe(e as Error);
    try {
      return await viaJsonp<T>(params, TIMEOUT_MS);
    } catch (e2) {
      throw new Error(`${reason} / ${(e2 as Error).message}`);
    }
  }
}

// 画面に出す用に、ブラウザ既定の英語メッセージを読める日本語へ寄せる
function describe(e: Error): string {
  if (e.name === 'AbortError') return '時間切れ';
  const m = e.message || '';
  if (/Failed to fetch|Load failed|NetworkError/i.test(m)) return 'サーバーに届きません';
  return m || '不明なエラー';
}

function unwrap<T>(data: T & { error?: string }): T {
  if (data && typeof data === 'object' && data.error) throw new Error(String(data.error));
  return data;
}

export const fetchBundle = () => call<Bundle>({ action: 'v2', mode: APP_MODE, t: Date.now() }).then(unwrap);
export const fetchCalendar = (year: number, month: number) =>
  call<CalEvent[]>({ action: 'calendar', year, month, t: Date.now() }).then(unwrap);

// ---- PIN ----
// PIN は家庭ごとに 1 つ（その家の子の誕生日 4 桁）。サーバーは 3 つのどれでも書き込みを通す。
// 端末は最初の 1 回だけ聞き、localStorage に覚える。値はログや画面に出さない。
const PIN_KEY = 'ramuse.pin';
const HOME_KEY = 'ramuse.home'; // この端末の家庭（'Airi'|'Miha'|'Rinka'）。whoAmIV2 の答え
export function getPin(): string { try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; } }
export function setPin(pin: string) {
  try { if (pin) localStorage.setItem(PIN_KEY, pin); else { localStorage.removeItem(PIN_KEY); localStorage.removeItem(HOME_KEY); } } catch { /* noop */ }
  if (!pin) homeFam.value = '';
}
function readHome(): string { try { return localStorage.getItem(HOME_KEY) || ''; } catch { return ''; } }
/** この端末の家庭。分からなければ ''（whoAmIV2 がまだ無いサーバー・未入力） */
export const homeFam = signal<string>(readHome());

// PIN入力を求めるUIは app 側で登録する（循環参照を避ける）
let pinPrompter: ((message: string) => Promise<string | null>) | null = null;
export function registerPinPrompter(fn: (message: string) => Promise<string | null>) { pinPrompter = fn; }

// 同時に 2 つの保存が PIN を待っても、シートは 1 枚・答えは両方に渡す（後の呼び出しが前の答えを消さない）
let pending: Promise<string | null> | null = null;
function askPin(message: string): Promise<string | null> {
  if (!pinPrompter) return Promise.resolve(null);
  if (!pending) pending = pinPrompter(message).finally(() => { pending = null; });
  return pending;
}

export const PIN_ASK = 'お子さんの誕生日 4 桁を入れてください（例：5月9日 → 0509）。この端末で 1 回だけです。';
export const PIN_WRONG = '誕生日の 4 桁が違うようです。月と日を 2 桁ずつ（5月9日 → 0509）でもう一度。';

export class RpcError extends Error {}

function b64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type RpcRes<T> = { ok: boolean; value?: T; error?: string };
// サーバーの約束：PIN が通らないときのエラー文言には「PIN」が入る
const isPinError = (e?: string) => /PIN/.test(e || '');
const rawRpc = <T>(method: string, pin: string, args: unknown[]) =>
  call<RpcRes<T>>({ action: 'v2rpc', method, pin, args64: b64url(JSON.stringify(args)), t: Date.now() });

// PIN が通ったあとに、どの家庭の PIN かを聞いて覚える。whoAmIV2 がまだ無いサーバー・通信の失敗は黙って無視
let whoInflight = false;
export async function learnHome(pin = getPin()): Promise<void> {
  if (!pin || whoInflight || IS_KID) return;
  whoInflight = true;
  try {
    const res = await rawRpc<string>('whoAmIV2', pin, []);
    const fam = res && res.ok && typeof res.value === 'string' ? res.value : '';
    if (fam && getPin() === pin) {
      try { localStorage.setItem(HOME_KEY, fam); } catch { /* noop */ }
      homeFam.value = fam;
    }
  } catch { /* 黙って無視 */ } finally { whoInflight = false; }
}

// 入れた PIN を覚える（覚えたら家庭名も聞く）
function remember(pin: string) {
  const fresh = getPin() !== pin;
  setPin(pin);
  if (fresh || !homeFam.value) void learnHome(pin);
}

// 書き込みRPC。PINが無ければ入力を促し、違えば聞き直す（3 回まで）。
// 覚えた PIN を消すのは、サーバーが「PIN」を含むエラーを返したときだけ。通信の失敗・ほかのエラーでは消さない。
export async function rpc<T>(method: string, args: unknown[]): Promise<T> {
  if (IS_KID) throw new RpcError('子供用アプリからは変更できません');
  let pin = getPin();
  let message = PIN_ASK;
  for (let attempt = 0; attempt < 3; attempt++) {
    const entered = !pin;
    if (!pin) {
      const v = await askPin(message);
      if (!v) throw new RpcError('キャンセルしました');
      pin = v;
    }
    let res: RpcRes<T>;
    try {
      res = await rawRpc<T>(method, pin, args);
    } catch (e) {
      // 通信の失敗。入れたばかりの PIN は捨てずに覚えておく（違っていれば次の保存でサーバーが PIN のエラーを返し、そこで聞き直す）
      if (entered) setPin(pin);
      throw e;
    }
    if (res && res.ok) { remember(pin); return res.value as T; }
    const err = (res && res.error) || 'error';
    if (isPinError(err)) { setPin(''); pin = ''; message = PIN_WRONG; continue; }
    // PIN の確かめは通った（ほかの理由で失敗）→ PIN は正しいので覚える
    remember(pin);
    throw new RpcError(err);
  }
  throw new RpcError('誕生日の 4 桁が違います');
}

/** 設定の「PIN を入れ直す」。書き込みはせず checkPinV2 で確かめてから覚える */
export async function reenterPin(): Promise<boolean> {
  if (IS_KID) return false;
  let message = PIN_ASK;
  for (let attempt = 0; attempt < 3; attempt++) {
    const v = await askPin(message);
    if (!v) return false;
    const res = await rawRpc<boolean>('checkPinV2', v, []);
    if (res && res.ok && res.value === true) { setPin(''); remember(v); return true; }
    if (res && !res.ok && !isPinError(res.error)) throw new RpcError(res.error || 'error');
    message = PIN_WRONG;
  }
  return false;
}
