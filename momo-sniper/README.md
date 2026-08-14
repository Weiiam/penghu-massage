# Momo 手機版自動搶購助手 v1.2.1

一支可直接貼入 Tampermonkey 的使用者腳本，針對 **momo 手機版（`m.momoshop.com.tw`）** 的限時開賣，做三段式對時衝刺、點擊成功驗證、規格 Drawer 自動選擇、跨頁 Session 守門，並內建 **DRY_RUN 彩排模式** 與登入 / 驗證碼偵測。

> ⚠️ **使用前請自行確認**：自動化下單可能牴觸 momo 的服務條款。本工具僅在**你自己的帳號**上，替你完成你本來就要手動做的購買動作；不繞過驗證碼、不做排隊機制破解、遇到人機驗證一律停手交人工。是否使用、如何使用，風險由使用者自負。

---

## 檔案

```
momo-sniper/
├── momo_sniper.user.js   ← 主程式（貼入 Tampermonkey）
├── README.md             ← 本說明
└── CHANGELOG.md          ← 版本紀錄
```

## 安裝

1. 瀏覽器安裝 [Tampermonkey](https://www.tampermonkey.net/) 擴充套件。
2. Tampermonkey → 「建立新腳本」，把 `momo_sniper.user.js` 全部內容貼上並儲存。
3. 進到目標商品頁（手機版網址開頭為 `https://m.momoshop.com.tw/goods.momo?i_code=...`），右上角應出現青色 HUD 面板。

## 運作流程（三段式）

```
載入商品頁
  ├─ 首次載入：5 次採樣對時（取最小 RTT 的樣本）
  └─ Reload 回來：沿用 GM 儲存的 offset，直接進衝刺
待機段 (T-60s 前)   ：靜置，每 5 分鐘背景重新對時
就位段 (T-60s~T-2s) ：倒數，鎖定 offset
衝刺段 (T-2s)       ：單次 reload → 10ms 高頻找按鈕
  ├─ 找到白名單按鈕 → 合成點擊 → 700ms 驗證窗口
  │     ├─ 生效 → 寫入 Session flag → Drawer 監聽（選規格→數量→確定）
  │     └─ 無效 → 繼續重試
  └─ 1.5s 未見按鈕 → 抖動重試 reload（最多 3 次）→ 30s 總逾時警示
結帳頁
  ├─ 無 Session flag → 守門攔截，不動作
  ├─ 白名單勾選同意條款 → 鎖定送單按鈕
  ├─ DRY_RUN=true  → 紅框標記按鈕，停在送出前
  └─ DRY_RUN=false → 自動送出 → 清除 Session flag
全程：登入頁 / 驗證碼偵測，命中即停止自動化並警示
```

## 設定重點（`CONFIG`）

| 欄位 | 預設 | 說明 |
| :-- | :-- | :--- |
| `TARGET_TIME` | `2026-08-15T12:00:00+08:00` | **必須含時區**的 ISO 格式；格式錯誤會直接警示中止 |
| `DRY_RUN` | `true` | **預設彩排模式**，停在最終送單前；實戰前務必先跑一次確認全流程 |
| `PREFERRED_SPEC` | `藍色 / L / 標準` | 依序比對關鍵字，都沒中則選第一個可選規格 |
| `QTY` | `1` | 大於 1 時自動點擊 drawer 內「＋」 |
| `RELOAD_ADVANCE_MS` | `2000` | T-2s 執行 reload；頁面載入偏慢可調大 |
| `MAX_RETRY_RELOADS` | `3` | 開賣後仍未見按鈕的重試上限 |
| `SPRINT_TIMEOUT_MS` | `30000` | 衝刺段總逾時（毫秒） |
| `CART_TIMEOUT_MS` | `60000` | 結帳頁自動化逾時（毫秒） |

## 上線前檢查清單

1. 保持 `DRY_RUN: true`，用**任一現售商品**完整走一次：點購買 → 選規格 → 進結帳 → 確認 HUD 顯示「🛑 DRY_RUN 完成」且最終按鈕被紅框標記。
2. 彩排中確認實際結帳頁 URL 有被 `route()` 的 `/cart|checkout|order/` 規則接住；若沒有，把該 URL 回報並調整正則。
3. 確認已登入 momo，且付款方式、收件地址已預設完成（腳本**不處理**付款方式選擇）。
4. 依目標商品調整 `PREFERRED_SPEC` 與 `TARGET_TIME`。
5. 彩排通過後，才把 `DRY_RUN` 改為 `false`。

## 已知限制

- Drawer / 按鈕 selector 為**通用特徵比對**（class 含 `drawer / popup / modal / layer / sheet` 等）；momo 改版或特殊活動頁可能需要現場微調 —— 這正是 DRY_RUN 彩排要抓的問題。
- HTTP `Date` header 為**秒級**精度，對時屬亞秒級（約 ±300~500ms），非真毫秒級。
- 驗證碼、簡訊驗證、排隊機制出現時**一律停手交人工**，不嘗試繞過。
- 付款方式 / 發票設定不在自動化範圍，依帳號預設值。

## 疑難排解

| 現象 | 可能原因 / 處置 |
| :-- | :--- |
| HUD 沒出現 | 網址非 `m.momoshop.com.tw`，或 Tampermonkey 未啟用該腳本 |
| 一直「待機中」不動 | `TARGET_TIME` 尚未到、或時區寫錯（少了 `+08:00`） |
| 「找不到規格確認按鈕」 | drawer class 特徵不符，DRY_RUN 下用 DevTools 查該按鈕實際 class 後微調 |
| 結帳頁「守門攔截」 | 未先在商品頁完成驗證成功的點擊；Session flag 未寫入（10 分鐘 TTL 過期亦會） |
| 結帳頁沒被接住 | 實際結帳 URL 不含 `cart/checkout/order`，於 `route()` 補上該路徑 |

---

_本工具為個人購物自動化用途，請遵守 momo 服務條款與相關法令，並自行承擔使用風險。_
