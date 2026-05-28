　# 📦 Browser-Based Inventory Management System

本アプリは、小規模な物流・店舗現場における「管理の煩雑さ」を解消することを目的とした在庫管理Webアプリです。
ブラウザさえあればサーバー設定不要で、本格的なデータベース（SQLite）を通じた堅牢な在庫管理が可能です。

---

## 🔗 プロジェクト・ドキュメント

採用担当者様向けに、設計からテストまで各工程のドキュメントを `docs` フォルダに整理しています。

1. [**📄 プロジェクト概要**](docs/01_project_overview.md)
2. [**📋 要件定義書**](docs/02_requirements.md)
3. [**🛠 技術選定基準**](docs/03_technology_selection.md)
4. [**🏗 システム構成・アーキテクチャ**](docs/04_system_architecture.md)
5. [**🗄 データベース設計**](docs/05_database_design.md)
6. [**🖥 画面仕様書**](docs/06_screen_spec.md)
7. [**🚀 セットアップガイド**](docs/07_setup.md)
8. [**📜 開発・検証ログ**](docs/08_development_log.md)
9. [**📱 画面遷移図 (HTML)**](docs/09_screen_flow.html)
10. [**👤 ユースケース図 (HTML)**](docs/10_usecase.html)

---

## 🚀 起動方法（クイックスタート）

1. 本リポジトリをクローンまたはダウンロードします。
2. ブラウザで `index.html` を開くか、ローカルサーバーを起動します。
   ```bash
   npx http-server -p 3000
   ```
3. 詳細な起動方法は [セットアップガイド](docs/07_setup.md) を参照してください。

---

## 🛠 使用技術

- **Frontend**: HTML / CSS / Vanilla JavaScript (ES6+)
- **Database**: SQLite (sql.js / WebAssembly 版)
- **Testing**: Playwright (End-to-End Testing)
