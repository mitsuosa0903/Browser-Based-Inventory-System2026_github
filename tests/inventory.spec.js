import { test, expect } from '@playwright/test';

test.describe('SQLite WASM Inventory System E2E Tests', () => {

  test.beforeEach(async ({ page }) => {
    // 1. Open the app homepage
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    
    // 2. Ensure database is fully initialized and persisted to IndexedDB
    await expect(page.locator('#storageStatus')).toContainText('Persistent');

    // 3. Reset the database to seed data to ensure clean, consistent state for each test
    await page.evaluate(async () => {
      if (typeof resetToSeedData === 'function') {
        await resetToSeedData();
      }
    });
  });





  test('Should load landing page and display initial dashboard statistics', async ({ page }) => {
    // Verify logo and title
    await expect(page.locator('header h1')).toContainText('SQLite WASM Inventory Manager');
    
    // Check initial statistics cards
    await expect(page.locator('#statTotalValue')).not.toBeEmpty();
    await expect(page.locator('#statTotalQty')).not.toBeEmpty();
    await expect(page.locator('#statTypesCount')).toContainText('5 種 / 3 分類');
  });

  test('Should filter inventory table by name search and category filter', async ({ page }) => {
    // Switch to Inventory tab
    await page.click('button:has-text("在庫一覧")');

    // Initial state: table should have multiple rows
    const rowsBefore = await page.locator('#inventoryTableBody tr').count();
    expect(rowsBefore).toBe(5); // 5 initial seed items fit in 1 page

    // Search for "りんご"
    await page.fill('#searchName', 'りんご');
    await page.waitForTimeout(200); // debounce time
    
    // Check that search filtered down rows
    const rowsAfterSearch = await page.locator('#inventoryTableBody tr').count();
    expect(rowsAfterSearch).toBe(1);
    await expect(page.locator('#inventoryTableBody tr >> td >> strong')).toContainText('有機りんご');

    // Reset search name
    await page.fill('#searchName', '');
    await page.waitForTimeout(200);

    // Filter by category "電化製品"
    await page.selectOption('#filterCategory', '電化製品');
    const rowsAfterCategory = await page.locator('#inventoryTableBody tr').count();
    expect(rowsAfterCategory).toBe(1);
    await expect(page.locator('#inventoryTableBody tr >> td >> strong')).toContainText('液晶モニター 24型');
  });

  test('Should register a new inventory item and recalculate totals', async ({ page }) => {
    // Switch to Inventory tab
    await page.click('button:has-text("在庫一覧")');

    // Fill in registration form
    await page.fill('#inputName', 'テストプロジェクター');
    await page.selectOption('#inputCategory', '電化製品');
    await page.fill('#inputQty', '3');
    await page.selectOption('#inputUnit', '台');
    await page.fill('#inputPrice', '45000');

    // Click register button
    await page.click('button:has-text("登録")');

    // Toast message check (filter by text to prevent strict mode multi-element error)
    const toast = page.locator('.toast.success', { hasText: '登録しました' });
    await expect(toast).toBeVisible();

    // Check row is added (it should appear on page 1 sorted by date or name)
    // Clear filters if any
    await page.fill('#searchName', '');
    await page.selectOption('#filterCategory', '');

    // Search for the new item to verify it exists
    await page.fill('#searchName', 'テストプロジェクター');
    await page.waitForTimeout(200);
    await expect(page.locator('#inventoryTableBody tr >> td >> strong')).toContainText('テストプロジェクター');
    
    // Check calculations (3 * 45000 = 135000)
    await expect(page.locator('#inventoryTableBody tr >> td.price-col').nth(1)).toContainText('¥135,000');
  });

  test('Should adjust stock quantities using plus/minus buttons and respect boundary limits', async ({ page }) => {
    // Switch to Inventory tab
    await page.click('button:has-text("在庫一覧")');

    // Filter to find "液晶モニター 24型" (Initial Qty: 4)
    await page.fill('#searchName', '液晶モニター 24型');
    await page.waitForTimeout(200);

    const qtySpan = page.locator('#inventoryTableBody tr >> .qty-val');
    await expect(qtySpan).toContainText('4 台');

    // Click plus button
    await page.click('#inventoryTableBody tr >> .qty-btn.plus');
    await expect(qtySpan).toContainText('5 台');

    // Click minus button twice
    await page.click('#inventoryTableBody tr >> .qty-btn.minus');
    await expect(qtySpan).toContainText('4 台');
    
    await page.click('#inventoryTableBody tr >> .qty-btn.minus');
    await expect(qtySpan).toContainText('3 台');

    // Reset filters
    await page.fill('#searchName', '');
    await page.waitForTimeout(200);

    // Filter "ミネラルウォーター" (Initial Qty: 0)
    await page.fill('#searchName', 'ミネラルウォーター');
    await page.waitForTimeout(200);
    const qtySpanWater = page.locator('#inventoryTableBody tr >> .qty-val');
    await expect(qtySpanWater).toContainText('0 ケース');

    // Try to decrement below 0
    await page.click('#inventoryTableBody tr >> .qty-btn.minus');
    // It should trigger a warning toast
    const warningToast = page.locator('.toast.warning');
    await expect(warningToast).toBeVisible();
    await expect(warningToast).toContainText('在庫数は 0 未満にできません');
    // Quantity should remain 0
    await expect(qtySpanWater).toContainText('0 ケース');
  });

  test('Should dynamically add new Master categories and units', async ({ page }) => {
    // Switch to Master Data tab
    await page.click('button:has-text("マスタ管理")');

    // Add new Category "オフィス家具"
    await page.fill('#newCategoryInput', 'オフィス家具');
    await page.click('form:has(#newCategoryInput) >> button[type="submit"]');

    // Add new Unit "枚"
    await page.fill('#newUnitInput', '枚');
    await page.click('form:has(#newUnitInput) >> button[type="submit"]');

    // Verify Master Lists contain new items
    await expect(page.locator('#categoryMasterList')).toContainText('オフィス家具');
    await expect(page.locator('#unitMasterList')).toContainText('枚');

    // Verify they are added to Inventory Form select options
    await page.click('button:has-text("在庫一覧")');
    const categoryOptions = await page.locator('#inputCategory option').allInnerTexts();
    expect(categoryOptions).toContain('オフィス家具');

    const unitOptions = await page.locator('#inputUnit option').allInnerTexts();
    expect(unitOptions).toContain('枚');
  });



  test('Should persist inventory changes across page refreshes using IndexedDB', async ({ page }) => {
    // Switch to Inventory tab
    await page.click('button:has-text("在庫一覧")');

    // Register a uniquely named item
    const uniqueItemName = '永続テスト商品_' + Date.now();
    await page.fill('#inputName', uniqueItemName);
    await page.selectOption('#inputCategory', '食品');
    await page.fill('#inputQty', '10');
    await page.selectOption('#inputUnit', '個');
    await page.fill('#inputPrice', '980');
    await page.click('button:has-text("登録")');

    // Wait for the specific registration success toast to ensure db save is completed
    const toast = page.locator('.toast.success', { hasText: '登録しました' });
    await expect(toast).toBeVisible();

    // Reload the page
    await page.reload();
    await page.waitForLoadState('domcontentloaded');

    // Ensure database is fully re-initialized from IndexedDB after reload
    await expect(page.locator('#storageStatus')).toContainText('Persistent');

    // Navigate to inventory list and search for the item
    await page.click('button:has-text("在庫一覧")');
    await page.fill('#searchName', uniqueItemName);
    await page.waitForTimeout(200);

    // Verify it still exists in the table
    await expect(page.locator('#inventoryTableBody tr >> td >> strong')).toContainText(uniqueItemName);
  });

});
