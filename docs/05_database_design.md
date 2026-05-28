# 🗄 データベース設計 (Database Design)

本システムは、ブラウザ内のWebAssemblyエンジン上で動作する**SQLite (SQLite3 v3.x 準拠)** をデータベースとして採用しています。本ドキュメントでは、そのデータベース構造、制約、および各種操作SQLについて解説します。

---

## 1. データベース物理・論理スキーマ

システムは以下の3つのテーブルで構成されています。
1. `inventory` (在庫トランザクションテーブル)
2. `categories` (カテゴリ分類マスタテーブル)
3. `units` (数量単位マスタテーブル)

### 1.1 ERダイアグラム (Mermaid形式)

```mermaid
erDiagram
    categories ||--o{ inventory : "cat (分類)"
    units ||--o{ inventory : "unit (単位)"

    inventory {
        INTEGER id PK "AUTOINCREMENT"
        TEXT date "登録日 (YYYY-MM-DD)"
        TEXT name "商品名"
        TEXT cat FK "カテゴリ (categories.name)"
        INTEGER qty "在庫数量 (>= 0)"
        TEXT unit FK "単位 (units.name)"
        INTEGER price "単価 (>= 0)"
    }

    categories {
        TEXT name PK "カテゴリ名 (UNIQUE)"
    }

    units {
        TEXT name PK "単位名 (UNIQUE)"
    }
```

---

## 2. テーブル定義 (DDL)

データベースの初期セットアップ（`init()`時）に実行されるスキーマ定義コードです。

```sql
-- カテゴリマスタテーブル
CREATE TABLE categories (
    name TEXT UNIQUE PRIMARY KEY
);

-- 単位マスタテーブル
CREATE TABLE units (
    name TEXT UNIQUE PRIMARY KEY
);

-- 在庫データテーブル
CREATE TABLE inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT, 
    date TEXT NOT NULL, 
    name TEXT NOT NULL, 
    cat TEXT, 
    qty INTEGER DEFAULT 0 CHECK (qty >= 0), 
    unit TEXT, 
    price INTEGER DEFAULT 0 CHECK (price >= 0),
    FOREIGN KEY(cat) REFERENCES categories(name) ON UPDATE CASCADE,
    FOREIGN KEY(unit) REFERENCES units(name) ON UPDATE CASCADE
);
```

### 2.1 各テーブル・カラム属性

#### categories テーブル (カテゴリ分類マスタ)
| カラム名 | 物理名 | データ型 | NULL | キー | 初期値 | 備考・制約 |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| カテゴリ名 | `name` | `TEXT` | NO | PK | - | 重複不可（UNIQUE）、主キー |

#### units テーブル (数量単位マスタ)
| カラム名 | 物理名 | データ型 | NULL | キー | 初期値 | 備考・制約 |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| 単位名 | `name` | `TEXT` | NO | PK | - | 重複不可（UNIQUE）、主キー |

#### inventory テーブル (在庫登録・調整データ)
| カラム名 | 物理名 | データ型 | NULL | キー | 初期値 | 備考・制約 |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| 在庫ID | `id` | `INTEGER` | NO | PK | - | 自動連番（AUTOINCREMENT） |
| 登録日 | `date` | `TEXT` | NO | - | - | 日付文字列（YYYY-MM-DD） |
| 商品名 | `name` | `TEXT` | NO | - | - | 品名（検索対象） |
| カテゴリ | `cat` | `TEXT` | YES | FK | - | categories.name への関連 |
| 在庫数量 | `qty` | `INTEGER` | NO | - | 0 | **`qty >= 0` のCHECK制約（負数防止）** |
| 単位 | `unit` | `TEXT` | YES | FK | - | units.name への関連 |
| 単価 | `price` | `INTEGER` | NO | - | 0 | **`price >= 0` のCHECK制約（負数防止）** |

---

## 3. データ整合性・セキュリティ対策

### 3.1 データベース制約による安全性保証
在庫管理システムにおいて最も致命的なエラーである**「在庫のマイナス推移」**を防ぐため、フロントエンド（JavaScript）側だけでなく、データベーススキーマ定義段階で `CHECK (qty >= 0)` 制約を設定しています。これにより、万が一プログラムのロジックに不具合があった場合や、予期しない負の値の更新命令（例：`UPDATE inventory SET qty = -100`）が発行された場合でも、データベースエンジンが処理をロールバック（拒否）し、データ整合性を破綻させません。

### 3.2 参照整合性の擬似ハンドリング
カテゴリマスタや単位マスタの値が削除された場合、登録されている在庫データの一部が孤立して無効な参照になってしまうのを防ぐため、削除処理の前に以下の検証クエリをアプリ側（JS）で走らせています。
```sql
-- カテゴリ「食品」が在庫データで使われているかを件数確認
SELECT COUNT(*) FROM inventory WHERE cat = '食品';
```
上記の結果が `0` の場合のみマスタデータの物理削除を実行可能にし、整合性を100%維持します。

---

## 4. 主要実行クエリ

### 4.1 新規在庫の登録 (INSERT)
```sql
INSERT INTO inventory (date, name, cat, qty, unit, price) 
VALUES ('2026-05-25', '有機りんご', '食品', 120, '個', 150);
```

### 4.2 在庫数量の増減調整 (UPDATE)
```sql
-- 数量を1つ増やす (安全な足し算)
UPDATE inventory SET qty = qty + 1 WHERE id = 1;

-- 数量を1つ減らす (0以上のCHECK制約により、現在のqtyが0の場合はエラー終了し、マイナスにならない)
UPDATE inventory SET qty = qty - 1 WHERE id = 1;
```

### 4.3 ダッシュボード用集計・分析 (SELECT & GROUP BY)
Chart.jsにロードするグラフ情報および合計値は、以下のSQLをメモリ内で実行して取得しています。
```sql
-- 1. 全在庫の合計資産総額および数量
SELECT SUM(qty * price) as total_value, SUM(qty) as total_qty FROM inventory;

-- 2. カテゴリ別の商品種別数と資産額 (ダッシュボードグラフ描画用)
SELECT cat, COUNT(*) as count, SUM(qty * price) as asset_value 
FROM inventory 
GROUP BY cat 
ORDER BY asset_value DESC;
```
