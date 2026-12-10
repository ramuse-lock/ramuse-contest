// V2シートの行をそのまま表す型（キーは日本語ヘッダーと一致）
export type Fam = string;

export type TaskKind = 'entry' | 'music' | 'backup_cd' | 'entry_fee' | 'view_fee' | 'other';
export type LedgerKind = 'receipt' | 'car' | 'fee' | 'settle' | 'other';

export interface Doc { label: string; url: string }

export interface Contest {
  ID: string;
  コンテスト名: string;
  開催日: string; // YYYY-MM-DD
  会場: string;
  部門: string;
  ラウンド: string; // 単発 / 予選 / 決勝
  シリーズ名: string;
  決勝ステータス: string; // 進出未定 / 進出決定 / ''
  集合時間: string;
  開始時間: string;
  終了時間: string;
  出演順: number | string;
  総組数: number | string;
  URL: string;
  Instagram: string;
  資料JSON: Doc[] | string;
  結果: string;
  結果詳細: string;
  キャンセル: boolean;
  メモ: string;
  更新日時: string;
}

export interface Task {
  ID: string;
  大会ID: string;
  種別: TaskKind;
  名前: string;
  期限日: string;
  当日: boolean;
  済: boolean;
  済日: string;
  単価?: number | string;
  数量?: number | string;
  /** 家庭ごとに券種×枚数が違うとき（観覧チケットなど）。あれば 単価×数量 より優先 */
  内訳JSON?: TaskBreakdown | string;
  台帳ID?: string;
  メモ: string;
  表示順: number | string;
  /** エントリーの受付開始（YYYY-MM-DD と HH:mm）。Googleカレンダーに【エントリー開始】で入る */
  開始日?: string;
  開始時間?: string;
  /** このやることの日付を入れたGoogleカレンダーの予定（エントリー開始・音源／観覧の期限）。サーバーが入れる */
  カレンダーID?: string;
}

/** 券種（大人 3,000／子供 1,500）と、家族ごとの枚数 qty[家族][券種] */
export interface TaskBreakdown {
  types: { label: string; price: number }[];
  qty: Record<string, Record<string, number>>;
  /** 家庭ごとの払い方（台帳に載せない家庭だけ持つ）。self＝自分で払った／none＝払わない（不参加）。無い家庭＝立て替え（台帳に載る）。
   *  みんな同じ単価のときも、ここだけ持つために types:[]・qty:{} で入れる（types が空なら「家庭ごと」の内訳としては扱わない） */
  pay?: Record<string, 'self' | 'none'>;
}

export interface LedgerItem { label: string; amount: number; targets: string[] }

export interface Ledger {
  ID: string;
  日付: string;
  内容: string;
  種別: LedgerKind;
  合計: number;
  支払者: string;
  大会ID: string;
  明細JSON: LedgerItem[] | string;
  負担JSON: Record<string, number> | string;
  車JSON: Record<string, unknown> | string;
  メモ: string;
  作成日時: string;
}

export interface Destination { ID: string; 名前: string; 片道距離: number; 行き高速代: number; 帰り高速代: number; メモ: string }
export interface Car { 家族: string; 車名: string; 燃費: number }

export interface Balance {
  paid: Record<string, number>;
  owed: Record<string, number>;
  net: Record<string, number>;
  transfers: { from: string; to: string; amount: number }[];
}

export interface Bundle {
  mode: 'adult' | 'kid';
  families: string[];
  contests: Contest[];
  tasks: Task[];
  ledger?: Ledger[];
  destinations?: Destination[];
  cars?: Car[];
  settings: Record<string, string | number>;
  balance?: Balance;
  generatedAt: string;
}

export interface CalEvent {
  id: string;
  title: string;
  start: string; // YYYY-MM-DD
  end?: string;
  isAllDay: boolean | string;
  startTime: string;
  location: string;
  color: string; // Google colorId
  isContest?: boolean | string;
  contestRowIndex?: number | string;
}
