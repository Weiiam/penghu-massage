# 版本紀錄

## v1.2.1

- **修正 `isVisible()` 漏判 `position: fixed` 彈層**：舊版以 `el.offsetParent` 為主要可見性依據，但 `position: fixed` 元素的 `offsetParent` 恆為 `null`，而 momo 手機版的規格 Drawer / 底部彈層幾乎都是 `fixed`。原邏輯會把這類彈層一律判為「不可見」，導致 `isDrawerOpen()` 與規格確認按鈕搜尋在真站可能靜默失效。改為以 `getComputedStyle` + `getBoundingClientRect` 綜合判斷，並對 `fixed` 元素特別放行。
- `isClickable()` 補上 `aria-disabled="true"` 判斷。
- HUD 版本字樣更新為 v1.2.1。

> 本版只動可見性判斷這一處核心 bug，其餘經審閱的三段式流程、對時、Session 守門、DRY_RUN 邏輯保持不變。

## v1.2.0

- 全新乾淨檔案，繁體字串校正、改用字串串接避免 template literal 損壞。
- `PREFERRED_SPEC` 改繁體「藍色 / L / 標準」。
- 主購買白名單與 drawer「確定」拆為 `BUY_WHITELIST` 與 `DRAWER_CONFIRM` 兩組。
- offset 以 `GM_setValue` 帶過 reload，回來直接進衝刺。
- 實作 `MAX_RETRY_RELOADS` 抖動重試、點擊後 700ms 驗證窗口、衝刺 30s 總逾時。
- Drawer 監聽改 `MutationObserver`（childList + class/style attributes）＋ 200ms 輪詢雙保險。
- 規格確認鈕改 400ms × 3 次重試，且只在 drawer 容器內搜尋。
- `loadedAfterTarget` 判斷：開賣後才載入則跳過 reload。
- 結帳 `finished` 旗標 + `clearTimeout` 防成功後誤觸。
- `detectBlocker()` 登入 / 驗證碼偵測、SPA 路由 hook（`pushState`/`replaceState`/`popstate`）。
- `@match` 改全站涵蓋、由內部 `route()` 分派；Session flag 改點擊驗證成功後才寫入。
