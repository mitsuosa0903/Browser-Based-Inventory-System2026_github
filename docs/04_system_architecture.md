# 🏗 システム構成・アーキテクチャ (System Architecture)

本システムは、利用者が導入時のサーバー構築やデータベース契約を一切行わずに即座に業務を開始できるよう、**「クライアントブラウザ内で完結するフル機能型データベースシステム」**として設計されています。

---

## 1. システム全体構成図 (Component Diagram)

本システムは、ブラウザ内のメモリ空間（SQLite）、永続化ストレージ（IndexedDB）、表示層（DOM / Chart.js）をJavaScriptロジックで制御する疎結合構造になっています。

```mermaid
flowchart TD
    subgraph Browser[Webブラウザ (クライアントサイド完結)]
        UI[index.html\n(UI/DOM表示)]
        Logic[JavaScript\n(アプリケーション制御・イベントハンドリング)]
        WASM[sql-wasm.js\n(WebAssembly版SQLiteエンジン)]
        MemDB[(In-Memory SQLite\n動作データベース)]
        IDB[(IndexedDB\n物理ファイル保存ストレージ)]
        Chart[Chart.js\n(グラフ描画ライブラリ)]
    end

    subgraph PCFilesystem[PCローカルファイルシステム]
        DBFile[SQLite バックアップファイル\n.db]
        CSVFile[在庫レポート\n.csv]
    end

    UI <-->|DOMイベント / 表示更新| Logic
    Logic <-->|SQLクエリの送信 / 実行結果の受取| WASM
    WASM <-->|高速読込/書込| MemDB
    
    Logic -->|書込発生時にバイナリ(Uint8Array)を自動エクスポート| IDB
    IDB -->|起動時に前回のバイナリをロード| Logic
    
    Logic -->|集計結果をバインド| Chart
    Chart -->|Canvas描画更新| UI

    Logic -->|ローカルファイル出力| DBFile
    Logic -->|CSV文字列変換出力| CSVFile
    DBFile -->|ファイル選択インポート| Logic

    style Browser fill:#f9f9f9,stroke:#333,stroke-width:2px
    style MemDB fill:#f4a261,stroke:#e76f51
    style IDB fill:#e76f51,stroke:#b53f2a,stroke-width:2px
    style UI fill:#a8dadc,stroke:#457b9d
    style Logic fill:#ffd166,stroke:#e9c46a
    style WASM fill:#e07a5f,stroke:#3d405b
    style Chart fill:#b5e2fa,stroke:#4a90e2
```

---

## 2. 処理フロー (Sequence Diagram)

在庫数が変更（「＋」ボタンをクリック）された際のデータの流れです。SQLiteへの書き込みと同時に、IndexedDBへのオートセーブとグラフの再描画が非同期で並列実行されます。

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant UI as UI (HTML/DOM)
    participant JS as JavaScript Logic
    participant DB as SQLite (sql.js WASM)
    participant IDB as IndexedDB
    participant Chart as Chart.js

    User->>UI: 1. 在庫数量「＋」ボタンをクリック
    UI->>JS: イベント検知
    JS->>JS: 2. 境界値バリデーション (負数チェック)
    JS->>DB: 3. 更新クエリ実行 (UPDATE inventory SET qty = qty + 1)
    DB-->>JS: クエリ完了 (エラーなし)
    
    par IndexedDB自動永続化
        JS->>DB: db.export() バイナリ抽出
        DB-->>JS: Uint8Array を返却
        JS->>IDB: transaction.put(binary)
        IDB-->>JS: 保存完了 (SQLite: Persistent)
    and ダッシュボード再描画
        JS->>DB: 集計クエリ実行 (SELECT cat, SUM(qty * price) ...)
        DB-->>JS: 集計レコード返却
        JS->>Chart: データを更新 (Chart.update())
        Chart-->>UI: Canvasグラフィックを更新
    end

    JS->>DB: 4. 最新の在庫テーブル取得 (SELECT)
    DB-->>JS: 在庫レコード配列
    JS->>UI: 5. 一覧表を動的再構築してレンダリング
    UI-->>User: 画面上の数値が書き換わり、トースト通知が出現
```

---

## 3. アーキテクチャのメリット

1. **データ転送の超高速性**
   - データの更新や検索はすべてPCのCPUとメモリ内（In-Memory）で処理されるため、ネットワーク通信遅延（Latency）が完全にゼロです。データベースアクセスがコンマ数ミリ秒で完了します。
2. **クラッシュセーフ**
   - IndexedDBへの書き込み処理はブラウザのバックグラウンドスレッドで非同期に行われるため、ユーザーの画面操作を一切阻害せず、タブが突然閉じられてもデータ消失を防ぐ高い堅牢性を保持しています。
3. **データ所有の透明性**
   - データベースのバックアップが「標準のSQLite形式ファイル」であるため、他のSQLiteツール（DB Browser for SQLiteなど）を使って中身を閲覧・編集したり、将来クラウド上のRDBサーバー（PostgreSQL等）にインポートしてデータを移行したりすることが極めて容易な疎結合設計になっています。
