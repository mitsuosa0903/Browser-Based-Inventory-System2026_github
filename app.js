// --- Global States ---
let db = null;
let sqlLogs = []; // App action logs

// Inventory table sorting states
let sortColumn = 'date';
let sortDirection = 'DESC';

// Inventory table filtering & search
let filterText = '';
let filterCat = '';

// Pagination
let currentPage = 1;
const rowsPerPage = 8;

// IndexedDB database configuration
const IDB_NAME = "SQLiteWasmInventoryDB";
const IDB_STORE = "sqlite_file";
const IDB_KEY = "database_binary";

// --- IndexedDB Wrapper Logic ---
function openIndexedDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(IDB_NAME, 1);
        request.onupgradeneeded = (e) => {
            const idb = e.target.result;
            if (!idb.objectStoreNames.contains(IDB_STORE)) {
                idb.createObjectStore(IDB_STORE);
            }
        };
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
    });
}

async function loadDbFromIndexedDB() {
    try {
        const idb = await openIndexedDB();
        return new Promise((resolve) => {
            const tx = idb.transaction(IDB_STORE, "readonly");
            const store = tx.objectStore(IDB_STORE);
            const request = store.get(IDB_KEY);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => resolve(null);
        });
    } catch (e) {
        console.error("IndexedDB error:", e);
        return null;
    }
}

async function saveDbToIndexedDB() {
    if (!db) return;
    try {
        const binary = db.export();
        const idb = await openIndexedDB();
        return new Promise((resolve, reject) => {
            const tx = idb.transaction(IDB_STORE, "readwrite");
            const store = tx.objectStore(IDB_STORE);
            const request = store.put(binary, IDB_KEY);
            tx.oncomplete = () => {
                document.getElementById('storageStatus').innerHTML = `<i data-lucide="database"></i><span>SQLite: Persistent (IndexedDB)</span>`;
                lucide.createIcons();
                resolve();
            };
            tx.onerror = () => reject(tx.error || request.error);
        });
    } catch (e) {
        console.error("Failed to save to IndexedDB:", e);
    }
}

async function clearIndexedDB() {
    try {
        const idb = await openIndexedDB();
        return new Promise((resolve, reject) => {
            const tx = idb.transaction(IDB_STORE, "readwrite");
            const store = tx.objectStore(IDB_STORE);
            const request = store.delete(IDB_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || request.error);
        });
    } catch (e) {
        console.error(e);
    }
}

// --- Application Init ---
async function init() {
    // Set default date in form to today
    document.getElementById('inputDate').valueAsDate = new Date();

    // Setup Theme from LocalStorage
    if (localStorage.getItem('theme') === 'dark' || 
        (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        document.body.classList.add('dark-mode');
        document.getElementById('themeIcon').setAttribute('data-lucide', 'sun');
    }

    try {
        // GitHub Pagesのディレクトリ構造に合わせ、WASMファイルを相対パスで読み込めるよう `./` を優先します。
        // ローカルでのテスト実行時など、相対パスでWASMファイルが見つからない（404等）場合はCDNからロードするようにフォールバックします。
        let locateFileUrl;
        try {
            const response = await fetch('./sql-wasm.wasm', { method: 'HEAD' });
            if (response.ok) {
                locateFileUrl = f => `./${f}`;
            } else {
                locateFileUrl = f => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/${f}`;
            }
        } catch (e) {
            locateFileUrl = f => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/${f}`;
        }
        
        const SQL = await initSqlJs({ locateFile: locateFileUrl });
        
        // Load from storage or setup fresh
        const storedBinary = await loadDbFromIndexedDB();
        if (storedBinary) {
            db = new SQL.Database(storedBinary);
            showToast("データベースを IndexedDB からロードしました", "success");
            document.getElementById('storageStatus').innerHTML = `<i data-lucide="database"></i><span>SQLite: Persistent (IndexedDB)</span>`;
        } else {
            db = new SQL.Database();
            setupInitialDatabase();
            await saveDbToIndexedDB();
            showToast("データベースを新規に作成しました (初期値ロード完了)", "success");
        }
        
        // Setup initial schema details and logs
        addSystemLog("SYSTEM INIT", "SQLite database initialized successfully.");
        
        refreshAllData();
        
    } catch (e) {
        console.error("Initialization error:", e);
        showToast("SQLite WASM の起動に失敗しました。外部 CDN の読込状況を確認してください。", "error");
    }
    
    lucide.createIcons();
}

function setupInitialDatabase() {
    db.run(`
        CREATE TABLE categories (name TEXT UNIQUE);
        CREATE TABLE units (name TEXT UNIQUE);
        CREATE TABLE inventory (
            id INTEGER PRIMARY KEY AUTOINCREMENT, 
            date TEXT NOT NULL, 
            name TEXT NOT NULL, 
            cat TEXT, 
            qty INTEGER DEFAULT 0 CHECK (qty >= 0), 
            unit TEXT, 
            price INTEGER DEFAULT 0 CHECK (price >= 0)
        );
    `);
    
    // Seed initial data
    db.run("INSERT INTO categories VALUES ('食品'),('備品'),('電化製品');");
    db.run("INSERT INTO units VALUES ('個'),('台'),('ケース');");
}

// --- Database Operations ---

function refreshAllData() {
    if (!db) return;
    refreshMasterDropdowns();
    renderInventoryTable();
    renderMasterDataLists();
    updateDashboardStats();
    renderCharts();
    
    // Refresh stats cards icons
    lucide.createIcons();
}

function refreshMasterDropdowns() {
    try {
        const categories = db.exec("SELECT name FROM categories ORDER BY name ASC");
        const units = db.exec("SELECT name FROM units ORDER BY name ASC");
        
        const catSelectInput = document.getElementById('inputCategory');
        const unitSelectInput = document.getElementById('inputUnit');
        const filterCatInput = document.getElementById('filterCategory');
        
        const catOpts = categories.length > 0 ? categories[0].values.map(v => `<option value="${v[0]}">${v[0]}</option>`).join('') : '';
        const unitOpts = units.length > 0 ? units[0].values.map(v => `<option value="${v[0]}">${v[0]}</option>`).join('') : '';
        
        catSelectInput.innerHTML = catOpts;
        unitSelectInput.innerHTML = unitOpts;
        
        // Preserve filter selection if possible
        const prevFilter = filterCatInput.value;
        filterCatInput.innerHTML = `<option value="">すべてのカテゴリ</option>` + (categories.length > 0 ? categories[0].values.map(v => `<option value="${v[0]}">${v[0]}</option>`).join('') : '');
        filterCatInput.value = prevFilter;
    } catch (e) {
        console.error(e);
    }
}

// Stats Cards Summary Values
function updateDashboardStats() {
    try {
        const totalValueRes = db.exec("SELECT SUM(qty * price) FROM inventory")[0].values[0][0] || 0;
        const totalQtyRes = db.exec("SELECT SUM(qty) FROM inventory")[0].values[0][0] || 0;
        const typesCountRes = db.exec("SELECT COUNT(*) FROM inventory")[0].values[0][0] || 0;
        const catCountRes = db.exec("SELECT COUNT(*) FROM categories")[0].values[0][0] || 0;
        const alertCountRes = db.exec("SELECT COUNT(*) FROM inventory WHERE qty <= 0")[0].values[0][0] || 0;
        
        document.getElementById('statTotalValue').innerText = `¥${totalValueRes.toLocaleString()}`;
        document.getElementById('statTotalQty').innerText = `${totalQtyRes.toLocaleString()} 個/台/箱`;
        document.getElementById('statTypesCount').innerText = `${typesCountRes} 種 / ${catCountRes} 分類`;
        document.getElementById('statAlertCount').innerText = alertCountRes;
        
        const alertCard = document.getElementById('alertCard');
        if (alertCountRes > 0) {
            alertCard.style.borderColor = "var(--danger)";
            alertCard.style.background = "var(--danger-light)";
        } else {
            alertCard.style.borderColor = "var(--border-color)";
            alertCard.style.background = "var(--bg-card)";
        }
    } catch (e) {
        console.error(e);
    }
}

// --- Inventory CRUD ---

async function registerItem() {
    const dateVal = document.getElementById('inputDate').value;
    const nameVal = document.getElementById('inputName').value.trim();
    const catVal = document.getElementById('inputCategory').value;
    const qtyVal = parseInt(document.getElementById('inputQty').value);
    const unitVal = document.getElementById('inputUnit').value;
    const priceVal = parseInt(document.getElementById('inputPrice').value);
    
    if (!nameVal || isNaN(qtyVal) || isNaN(priceVal)) {
        showToast("必須項目をすべて正しく入力してください", "error");
        return;
    }
    
    const sql = `INSERT INTO inventory (date, name, cat, qty, unit, price) VALUES (?, ?, ?, ?, ?, ?)`;
    try {
        db.run(sql, [dateVal, nameVal, catVal, qtyVal, unitVal, priceVal]);
        addSystemLog("INSERT", `Added product "${nameVal}" into inventory.`);
        
        // Save to IndexedDB (asynchronous)
        await saveDbToIndexedDB();
        
        // Reset name, qty, price inputs
        document.getElementById('inputName').value = '';
        document.getElementById('inputQty').value = '1';
        document.getElementById('inputPrice').value = '';
        document.getElementById('inputDate').valueAsDate = new Date();
        
        showToast(`「${nameVal}」を登録しました`, "success");
        refreshAllData();
    } catch (e) {
        showToast(`登録エラー: ${e.message}`, "error");
    }
}

async function adjustQty(id, change, name) {
    const sql = `UPDATE inventory SET qty = qty + ? WHERE id = ?`;
    try {
        const currQty = db.exec("SELECT qty FROM inventory WHERE id = ?", [id])[0].values[0][0];
        if (currQty + change < 0) {
            showToast("在庫数は 0 未満にできません", "warning");
            return;
        }
        
        db.run(sql, [change, id]);
        addSystemLog("UPDATE", `Adjusted quantity of "${name}" by ${change > 0 ? '+' : ''}${change}.`);
        
        await saveDbToIndexedDB();
        
        showToast(`数量を更新しました`, "success");
        refreshAllData();
    } catch (e) {
        showToast(`更新エラー: ${e.message}`, "error");
    }
}

let deleteTargetId = null;

function promptDeleteItem(id, name) {
    deleteTargetId = id;
    document.getElementById('deleteItemDetails').innerText = `【商品ID: ${id}】 ${name}`;
    openModal('deleteModal');
}

document.getElementById('deleteConfirmBtn').onclick = async function() {
    if (deleteTargetId !== null) {
        try {
            const nameRes = db.exec("SELECT name FROM inventory WHERE id = ?", [deleteTargetId]);
            const name = nameRes[0].values[0][0];
            
            db.run("DELETE FROM inventory WHERE id = ?", [deleteTargetId]);
            addSystemLog("DELETE", `Removed product "${name}" (ID: ${deleteTargetId}) from inventory.`);
            
            await saveDbToIndexedDB();
            
            showToast(`在庫「${name}」を削除しました`, "success");
            closeModal('deleteModal');
            deleteTargetId = null;
            refreshAllData();
        } catch (e) {
            showToast(`削除エラー: ${e.message}`, "error");
        }
    }
};

// --- Inventory rendering, filtering, sorting, pagination ---

function handleFilterChange() {
    filterText = document.getElementById('searchName').value.toLowerCase();
    filterCat = document.getElementById('filterCategory').value;
    currentPage = 1; 
    renderInventoryTable();
}

function handleSort(column) {
    if (sortColumn === column) {
        sortDirection = sortDirection === 'ASC' ? 'DESC' : 'ASC';
    } else {
        sortColumn = column;
        sortDirection = 'DESC'; 
    }
    renderInventoryTable();
}

function renderInventoryTable() {
    const tableBody = document.getElementById('inventoryTableBody');
    if (!db) return;
    
    ['date', 'name', 'cat', 'price', 'subtotal'].forEach(col => {
        const span = document.getElementById(`sort-${col}`);
        if (span) span.innerHTML = '';
    });
    
    const activeSpan = document.getElementById(`sort-${sortColumn}`);
    if (activeSpan) {
        activeSpan.innerHTML = sortDirection === 'ASC' ? ' ▲' : ' ▼';
        activeSpan.style.color = "var(--primary)";
    }
    
    let baseQuery = `SELECT id, date, name, cat, qty, unit, price, (qty * price) as subtotal FROM inventory`;
    let countQuery = `SELECT COUNT(*) FROM inventory`;
    let params = [];
    let conditions = [];
    
    if (filterText) {
        conditions.push(`LOWER(name) LIKE ?`);
        params.push(`%${filterText}%`);
    }
    if (filterCat) {
        conditions.push(`cat = ?`);
        params.push(filterCat);
    }
    
    if (conditions.length > 0) {
        const whereClause = " WHERE " + conditions.join(" AND ");
        baseQuery += whereClause;
        countQuery += whereClause;
    }
    
    let orderColumn = sortColumn;
    if (sortColumn === 'subtotal') {
        orderColumn = 'subtotal';
    }
    baseQuery += ` ORDER BY ${orderColumn} ${sortDirection}, id DESC`;
    
    let totalRows = 0;
    try {
        const countRes = db.exec(countQuery, params);
        if (countRes.length > 0) {
            totalRows = countRes[0].values[0][0];
        }
    } catch (e) {
        console.error("Count query error:", e);
    }
    
    const totalPages = Math.ceil(totalRows / rowsPerPage) || 1;
    if (currentPage > totalPages) currentPage = totalPages;
    const offset = (currentPage - 1) * rowsPerPage;
    
    baseQuery += ` LIMIT ? OFFSET ?`;
    const finalParams = [...params, rowsPerPage, offset];
    
    let html = '';
    try {
        const result = db.exec(baseQuery, finalParams);
        
        if (result.length > 0 && result[0].values.length > 0) {
            result[0].values.forEach(r => {
                const id = r[0];
                const date = r[1];
                const name = r[2];
                const cat = r[3];
                const qty = r[4];
                const unit = r[5];
                const price = r[6];
                const subtotal = r[7];
                
                const isOut = qty <= 0;
                const rowClass = isOut ? 'class="warning-row"' : '';
                
                html += `<tr ${rowClass}>
                    <td>${date}</td>
                    <td><strong>${escapeHTML(name)}</strong> ${isOut ? '<span style="color:var(--danger); font-size:10px; font-weight:bold; background:var(--danger-light); padding:2px 6px; border-radius:4px; margin-left:4px;">在庫切れ</span>' : ''}</td>
                    <td><span class="category-badge">${escapeHTML(cat || '未設定')}</span></td>
                    <td>
                        <div class="qty-controls">
                            <button class="qty-btn minus" onclick="adjustQty(${id}, -1, '${escapeQuote(name)}')" title="1つ減らす">-</button>
                            <span class="qty-val" style="${isOut ? 'color: var(--danger); font-weight: bold;' : ''}">${qty} <small style="color: var(--text-muted); font-weight: normal;">${escapeHTML(unit || '個')}</small></span>
                            <button class="qty-btn plus" onclick="adjustQty(${id}, 1, '${escapeQuote(name)}')" title="1つ増やす">+</button>
                        </div>
                    </td>
                    <td class="price-col" style="text-align: right;">¥${price.toLocaleString()}</td>
                    <td class="price-col" style="text-align: right; font-weight: bold; color: var(--primary);">¥${subtotal.toLocaleString()}</td>
                    <td style="text-align: center;">
                        <button class="btn-inline-del" onclick="promptDeleteItem(${id}, '${escapeQuote(name)}')" title="削除">
                            <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                        </button>
                    </td>
                </tr>`;
            });
        } else {
            html = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 30px;">該当する在庫データが見つかりません</td></tr>`;
        }
    } catch(e) {
        console.error("Inventory SELECT failed:", e);
        html = `<tr><td colspan="7" style="text-align: center; color: var(--danger); padding: 30px;">SQLエラーが発生しました: ${e.message}</td></tr>`;
    }
    
    tableBody.innerHTML = html;
    lucide.createIcons();
    
    const startRange = totalRows === 0 ? 0 : offset + 1;
    const endRange = Math.min(offset + rowsPerPage, totalRows);
    document.getElementById('paginationInfo').innerText = `${startRange} - ${endRange} 件を表示 / 全 ${totalRows} 件`;
    
    renderPaginationButtons(totalPages);
}

function renderPaginationButtons(totalPages) {
    const container = document.getElementById('paginationControls');
    let html = '';
    
    html += `<button class="page-btn" onclick="goToPage(1)" ${currentPage === 1 ? 'disabled' : ''}><i data-lucide="chevrons-left" style="width:14px;height:14px;"></i></button>`;
    html += `<button class="page-btn" onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px;height:14px;"></i></button>`;
    
    let start = Math.max(1, currentPage - 2);
    let end = Math.min(totalPages, currentPage + 2);
    
    for (let i = start; i <= end; i++) {
        html += `<button class="page-btn ${currentPage === i ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
    }
    
    html += `<button class="page-btn" onclick="goToPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px;height:14px;"></i></button>`;
    html += `<button class="page-btn" onclick="goToPage(${totalPages})" ${currentPage === totalPages ? 'disabled' : ''}><i data-lucide="chevrons-right" style="width:14px;height:14px;"></i></button>`;
    
    container.innerHTML = html;
    lucide.createIcons();
}

function goToPage(page) {
    currentPage = page;
    renderInventoryTable();
}

// --- Master Data CRUD ---

function renderMasterDataLists() {
    if (!db) return;
    
    const catContainer = document.getElementById('categoryMasterList');
    const unitContainer = document.getElementById('unitMasterList');
    
    try {
        const categories = db.exec("SELECT name FROM categories ORDER BY name ASC");
        const units = db.exec("SELECT name FROM units ORDER BY name ASC");
        
        let catHtml = '';
        if (categories.length > 0 && categories[0].values.length > 0) {
            categories[0].values.forEach(v => {
                const name = v[0];
                catHtml += `<div class="master-row">
                    <span>${escapeHTML(name)}</span>
                    <button class="btn-inline-del" onclick="handleRemoveMaster('category', '${escapeQuote(name)}')" title="マスタから削除">
                        <i data-lucide="trash-2" style="width:15px; height:15px;"></i>
                    </button>
                </div>`;
            });
        } else {
            catHtml = `<div style="padding:16px; text-align:center; color:var(--text-muted);">登録されているカテゴリはありません</div>`;
        }
        
        let unitHtml = '';
        if (units.length > 0 && units[0].values.length > 0) {
            units[0].values.forEach(v => {
                const name = v[0];
                unitHtml += `<div class="master-row">
                    <span>${escapeHTML(name)}</span>
                    <button class="btn-inline-del" onclick="handleRemoveMaster('unit', '${escapeQuote(name)}')" title="マスタから削除">
                        <i data-lucide="trash-2" style="width:15px; height:15px;"></i>
                    </button>
                </div>`;
            });
        } else {
            unitHtml = `<div style="padding:16px; text-align:center; color:var(--text-muted);">登録されている単位はありません</div>`;
        }
        
        catContainer.innerHTML = catHtml;
        unitContainer.innerHTML = unitHtml;
        
        lucide.createIcons();
    } catch (e) {
        console.error(e);
    }
}

async function handleAddMaster(type) {
    const input = document.getElementById(type === 'category' ? 'newCategoryInput' : 'newUnitInput');
    const val = input.value.trim();
    if (!val) return;
    
    const table = type === 'category' ? 'categories' : 'units';
    try {
        db.run(`INSERT INTO ${table} (name) VALUES (?)`, [val]);
        addSystemLog("INSERT", `Added new ${type} master value "${val}".`);
        
        await saveDbToIndexedDB();
        
        input.value = '';
        showToast(`${type === 'category' ? 'カテゴリ' : '単位'}「${val}」を追加しました`, "success");
        refreshAllData();
    } catch(e) {
        showToast("登録エラー: 既に登録されているか、不正な文字が含まれています", "error");
    }
}

async function handleRemoveMaster(type, name) {
    const table = type === 'category' ? 'categories' : 'units';
    const column = type === 'category' ? 'cat' : 'unit';
    
    try {
        const checkRes = db.exec(`SELECT COUNT(*) FROM inventory WHERE ${column} = ?`, [name]);
        const count = checkRes[0].values[0][0];
        
        if (count > 0) {
            showToast(`この値は現在 ${count} 件の在庫データで使用中のため削除できません。`, "warning");
            return;
        }
        
        db.run(`DELETE FROM ${table} WHERE name = ?`, [name]);
        addSystemLog("DELETE", `Removed ${type} master value "${name}".`);
        
        await saveDbToIndexedDB();
        
        showToast(`マスタ値「${name}」を削除しました`, "success");
        refreshAllData();
    } catch(e) {
        showToast(`削除エラー: ${e.message}`, "error");
    }
}

// --- Maintenance & Backup Page Logic ---

function exportDatabaseFile() {
    if (!db) return;
    try {
        const binary = db.export();
        const blob = new Blob([binary], { type: "application/x-sqlite3" });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement("a");
        a.href = url;
        a.download = `inventory_system_${new Date().toISOString().slice(0,10)}.db`;
        document.body.appendChild(a);
        a.click();
        
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showToast("SQLite データベースファイルをダウンロードしました", "success");
    } catch(e) {
        showToast(`エクスポート失敗: ${e.message}`, "error");
    }
}

function importDatabaseFile() {
    const fileInput = document.getElementById('dbFileInput');
    const file = fileInput.files[0];
    
    if (!file) {
        showToast("インポートする .db ファイルを選択してください", "warning");
        return;
    }
    
    const reader = new FileReader();
    reader.onload = async function() {
        try {
            const SQL = await initSqlJs({ locateFile: f => `./${f}` });
            const Uints = new Uint8Array(reader.result);
            
            const header = String.fromCharCode.apply(null, Uints.subarray(0, 15));
            if (!header.startsWith("SQLite format 3")) {
                showToast("無効なデータベースファイルです。有効な SQLite3 ファイルを選択してください。", "error");
                return;
            }
            
            db = new SQL.Database(Uints);
            await saveDbToIndexedDB();
            
            showToast("データベースの復元が完了しました", "success");
            fileInput.value = ''; 
            addSystemLog("DB RESTORE", "Imported SQLite .db file and restored database.");
            
            refreshAllData();
            
        } catch(e) {
            showToast(`インポートエラー: ${e.message}`, "error");
        }
    };
    reader.readAsArrayBuffer(file);
}

function confirmResetToSeed() {
    if (confirm("データベースを初期のデモデータにリセットします。現在登録されているデータは上書きされます。よろしいですか？")) {
        resetToSeedData();
    }
}

async function resetToSeedData() {
    try {
        db.run("DROP TABLE IF EXISTS inventory;");
        db.run("DROP TABLE IF EXISTS categories;");
        db.run("DROP TABLE IF EXISTS units;");
        
        setupInitialDatabase();
        
        const seedSql = `
            INSERT INTO inventory (date, name, cat, qty, unit, price) VALUES
            ('2026-05-25', '有機りんご', '食品', 120, '個', 150),
            ('2026-05-24', 'コピー用紙 A4', '備品', 15, 'ケース', 2400),
            ('2026-05-23', '液晶モニター 24型', '電化製品', 4, '台', 18500),
            ('2026-05-22', 'ミネラルウォーター', '食品', 0, 'ケース', 1200),
            ('2026-05-21', 'エルゴノミクスチェア', '備品', 2, '台', 28000);
        `;
        db.run(seedSql);
        
        await saveDbToIndexedDB();
        
        showToast("デモデータにリセットされました", "success");
        addSystemLog("DB RESET", "Reset SQLite database to seed data.");
        refreshAllData();
    } catch(e) {
        showToast(`リセットエラー: ${e.message}`, "error");
    }
}

function confirmClearDatabase() {
    if (confirm("警告: データベースの全テーブルデータを消去します（マスタ分類を含む）。本当によろしいですか？")) {
        clearAllDatabaseData();
    }
}

async function clearAllDatabaseData() {
    try {
        db.run("DELETE FROM inventory;");
        db.run("DELETE FROM categories;");
        db.run("DELETE FROM units;");
        
        await saveDbToIndexedDB();
        
        showToast("データベースを空に初期化しました", "success");
        addSystemLog("DB CLEAR", "Cleared all tables in SQLite database.");
        refreshAllData();
    } catch(e) {
        showToast(`エラー: ${e.message}`, "error");
    }
}

// --- CSV Export Logic ---

function exportCSV() {
    try {
        const result = db.exec("SELECT date, name, cat, qty, unit, price, (qty * price) as subtotal FROM inventory ORDER BY date DESC, id DESC");
        
        if (result.length === 0 || result[0].values.length === 0) {
            showToast("出力する在庫データがありません", "warning");
            return;
        }
        
        const headers = ["日付", "商品名", "カテゴリ", "在庫数", "単位", "単価", "小計"];
        let csvContent = "\uFEFF"; 
        csvContent += headers.join(",") + "\n";
        
        result[0].values.forEach(row => {
            const escapedRow = row.map(val => {
                if (val === null) return '';
                let cell = val.toString().replace(/"/g, '""');
                if (cell.includes(",") || cell.includes("\n") || cell.includes('"')) {
                    cell = `"${cell}"`;
                }
                return cell;
            });
            csvContent += escapedRow.join(",") + "\n";
        });
        
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `inventory_export_${new Date().toISOString().slice(0,10)}.csv`;
        document.body.appendChild(a);
        a.click();
        
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showToast("CSVファイルを出力しました", "success");
        
    } catch(e) {
        showToast(`CSV出力エラー: ${e.message}`, "error");
    }
}

// --- Visual Chart Render (Chart.js) ---

let categoryPieChart = null;
let assetBarChart = null;

function renderCharts() {
    const ctxPie = document.getElementById('categoryPieChart');
    const ctxBar = document.getElementById('assetBarChart');
    
    if (!ctxPie || !ctxBar) return;
    
    let labels = [];
    let counts = [];
    let values = [];
    
    try {
        const queryRes = db.exec(`
            SELECT cat, COUNT(*) as count, SUM(qty * price) as asset_value 
            FROM inventory 
            GROUP BY cat 
            ORDER BY asset_value DESC
        `);
        
        if (queryRes.length > 0 && queryRes[0].values.length > 0) {
            queryRes[0].values.forEach(r => {
                labels.push(r[0] || '未設定');
                counts.push(r[1]);
                values.push(r[2]);
            });
        }
    } catch (e) {
        console.error("Chart query failed:", e);
    }
    
    const isDark = document.body.classList.contains('dark-mode');
    const textColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? '#1e293b' : '#e2e8f0';
    
    const baseColors = [
        'rgba(16, 185, 129, 0.75)',  
        'rgba(59, 130, 246, 0.75)',  
        'rgba(245, 158, 11, 0.75)',  
        'rgba(139, 92, 246, 0.75)',  
        'rgba(244, 63, 94, 0.75)',   
        'rgba(100, 116, 139, 0.75)'  
    ];
    
    const borderColors = [
        'rgba(16, 185, 129, 1)',
        'rgba(59, 130, 246, 1)',
        'rgba(245, 158, 11, 1)',
        'rgba(139, 92, 246, 1)',
        'rgba(244, 63, 94, 1)',
        'rgba(100, 116, 139, 1)'
    ];

    if (categoryPieChart) categoryPieChart.destroy();
    if (assetBarChart) assetBarChart.destroy();
    
    if (labels.length === 0) {
        labels = ['データなし'];
        counts = [0];
        values = [0];
    }
    
    categoryPieChart = new Chart(ctxPie, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: counts,
                backgroundColor: baseColors.slice(0, labels.length),
                borderColor: borderColors.slice(0, labels.length),
                borderWidth: 1.5,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: textColor,
                        font: { family: 'Outfit', size: 12 }
                    }
                }
            }
        }
    });

    assetBarChart = new Chart(ctxBar, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: '資産総額 (円)',
                data: values,
                backgroundColor: baseColors.slice(0, labels.length),
                borderColor: borderColors.slice(0, labels.length),
                borderWidth: 1,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    ticks: { color: textColor, font: { family: 'Outfit' } },
                    grid: { display: false }
                },
                y: {
                    ticks: {
                        color: textColor,
                        font: { family: 'Outfit' },
                        callback: (v) => '¥' + v.toLocaleString()
                    },
                    grid: { color: gridColor }
                }
            }
        }
    });
}

function addSystemLog(action, description) {
    console.log(`[${action}] ${description}`);
}

// --- Toast and modal helpers ---

function showToast(message, type = "success") {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconName = "check-circle";
    if (type === "error") iconName = "x-circle";
    if (type === "warning") iconName = "alert-triangle";
    
    toast.innerHTML = `<i data-lucide="${iconName}"></i> <span>${escapeHTML(message)}</span>`;
    container.appendChild(toast);
    
    lucide.createIcons();
    
    setTimeout(() => { toast.classList.add('active'); }, 10);
    
    setTimeout(() => {
        toast.classList.remove('active');
        setTimeout(() => { toast.remove(); }, 300);
    }, 3500);
}

function openModal(id) {
    document.getElementById(id).classList.add('active');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
    if (id === 'deleteModal') deleteTargetId = null;
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    const eventBtn = Array.from(document.querySelectorAll('.tab-bar .tab-btn')).find(btn => btn.innerText.includes(
        tabId === 'dashboard' ? 'ダッシュボード' :
        tabId === 'inventory' ? '在庫一覧' :
        tabId === 'master' ? 'マスタ管理' : '設定・保守'
    ));
    if (eventBtn) eventBtn.classList.add('active');

    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.remove('active');
    });
    document.getElementById(`tab-${tabId}`).classList.add('active');
    
    if (tabId === 'dashboard') {
        renderCharts();
    }
}

function toggleTheme() {
    const isDark = document.body.classList.toggle('dark-mode');
    const themeIcon = document.getElementById('themeIcon');
    
    if (isDark) {
        themeIcon.setAttribute('data-lucide', 'sun');
        localStorage.setItem('theme', 'dark');
        showToast("ダークモードを有効にしました", "success");
    } else {
        themeIcon.setAttribute('data-lucide', 'moon');
        localStorage.setItem('theme', 'light');
        showToast("ライトモードを有効にしました", "success");
    }
    
    lucide.createIcons();
    renderCharts();
}

function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

function escapeQuote(str) {
    return str.replace(/'/g, "\\'");
}

init();
