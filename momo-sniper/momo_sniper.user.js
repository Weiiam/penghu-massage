// ==UserScript==
// @name         Momo 手機版高勝率自動搶購助手
// @namespace    https://tampermonkey.net/
// @version      1.2.1
// @description  三段式開賣策略、點擊成功驗證、Drawer 自動選規格、Session 跨頁守門、DRY_RUN 彩排、登入/驗證碼偵測
// @author       Vibe Coding Partner
// @match        https://m.momoshop.com.tw/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @run-at       document-end
// ==/UserScript==

(function () {
    'use strict';

    // ==================== 設定區 ====================
    // 目標商品：【TAKARA TOMY】BEYBLADE X 戰鬥陀螺X UX-15 鮫鯊狂鱗改造組（NT$795）
    // 短網址 https://momo.dm/jneUFR → 開啟後複製瀏覽器上的完整網址確認 i_code
    const CONFIG = {
        TARGET_TIME: "2026-08-15T07:00:00+08:00", // 開搶時間：8/15 台灣時間 07:00（含 +08:00 時區）
        CHECK_INTERVAL: 10,          // 衝刺段輪詢間隔 (ms)
        DRY_RUN: false,              // false: 正式模式，會真的送出訂單！（彩排時暫時改回 true）
        AUTO_SUBMIT_ORDER: true,
        RELOAD_ADVANCE_MS: 2000,     // T-2s 執行單次 reload
        MAX_RETRY_RELOADS: 3,        // reload 後仍未開賣的最大重試次數
        RETRY_RELOAD_AFTER_MS: 1500, // 衝刺段等待多久沒看到可買按鈕就再 reload
        VERIFY_WINDOW_MS: 700,       // 點擊後驗證窗口
        SPRINT_TIMEOUT_MS: 30000,    // 開賣後最多嘗試 30 秒
        CART_TIMEOUT_MS: 60000,      // 結帳頁自動化逾時
        PREFERRED_SPEC: [],          // 此改造組為單一 SKU、無顏色/尺寸規格；留空，若意外跳出彈層則自動選第一個可選項
        QTY: 1
    };

    const BUY_WHITELIST      = ["直接購買", "立即搶購", "馬上買", "立即購買"];
    const BUY_BLACKLIST      = ["尚未開賣", "已售完", "售完", "補貨中", "暫停銷售", "無法購買", "銷售一空", "加入追蹤"];
    const DRAWER_CONFIRM     = ["確定", "確認", "直接購買", "立即購買"];
    const CHECKOUT_WHITELIST = ["確認結帳", "送出訂單", "前往結帳", "結帳"];
    const CHECKOUT_BLACKLIST = ["返回", "繼續購物", "取消", "刪除"];

    const KEY_RELOAD_STATE = 'momo_reload_state';   // { count, offset, ts } — 跨 reload 保留
    const KEY_SESSION      = 'momo_snipe_session';  // { goodsId, ts } — 結帳頁守門用
    const SESSION_TTL_MS   = 10 * 60 * 1000;
    const RELOAD_STATE_TTL = 60 * 1000;

    let serverTimeOffset = 0;
    let cleanupFns = []; // SPA 路由切換時清理 timer / observer

    // ==================== 工具 ====================
    function addCleanup(fn) { cleanupFns.push(fn); }
    function runCleanup() { cleanupFns.forEach(fn => { try { fn(); } catch (e) {} }); cleanupFns = []; }

    function managedInterval(fn, ms) {
        const id = setInterval(fn, ms);
        addCleanup(() => clearInterval(id));
        return id;
    }
    function managedTimeout(fn, ms) {
        const id = setTimeout(fn, ms);
        addCleanup(() => clearTimeout(id));
        return id;
    }

    function getAccurateNow() { return Date.now() + serverTimeOffset; }

    // v1.2.1：position:fixed 的 drawer / bottom-sheet 其 offsetParent 為 null，
    // 舊版一律判為不可見會漏掉手機版彈層。改以 computedStyle + boundingRect 綜合判斷。
    function isVisible(el) {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') return false;
        if (style.pointerEvents === 'none') return false;
        if (parseFloat(style.opacity) === 0) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        // 非 fixed 元素若無 offsetParent（例如祖先 display:none）視為隱藏；
        // fixed 元素 offsetParent 恆為 null，交由上面的尺寸判斷把關。
        if (style.position !== 'fixed' && !el.offsetParent) return false;
        return true;
    }

    function isClickable(el) {
        if (!isVisible(el)) return false;
        if (el.disabled || el.hasAttribute('disabled')) return false;
        if (el.classList.contains('disabled')) return false;
        if (el.getAttribute('aria-disabled') === 'true') return false;
        return true;
    }

    function findButton(whitelist, blacklist, root) {
        const scope = root || document;
        const elements = Array.from(scope.querySelectorAll('a, button, div[role="button"], span[role="button"]'));
        for (const el of elements) {
            if (!isClickable(el)) continue;
            const text = el.textContent.trim();
            if (!text || text.length > 30) continue; // 排除大容器誤判
            if (blacklist.some(b => text.includes(b))) continue;
            if (whitelist.some(w => text.includes(w))) return el;
        }
        return null;
    }

    function triggerSyntheticClick(el) {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2 + (Math.random() * 4 - 2);
        const clientY = rect.top + rect.height / 2 + (Math.random() * 4 - 2);
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => {
            const EvtCtor = type.startsWith('pointer') ? PointerEvent : MouseEvent;
            try {
                el.dispatchEvent(new EvtCtor(type, {
                    bubbles: true, cancelable: true, view: window, clientX, clientY
                }));
            } catch (e) { /* 舊環境無 PointerEvent 時忽略 */ }
        });
    }

    // ==================== HUD ====================
    let hudElement = null;
    function initHUD() {
        if (document.getElementById('sniper-hud')) {
            hudElement = document.getElementById('sniper-hud');
            return;
        }
        hudElement = document.createElement('div');
        hudElement.id = 'sniper-hud';
        hudElement.style.cssText = [
            'position:fixed', 'top:10px', 'right:10px', 'z-index:2147483647',
            'background:rgba(0,0,0,0.85)', 'color:#00ffcc', 'font-family:monospace',
            'padding:10px 14px', 'border-radius:8px', 'font-size:12px',
            'box-shadow:0 4px 12px rgba(0,0,0,0.5)', 'border:1px solid #00ffcc',
            'pointer-events:none', 'line-height:1.5', 'max-width:70vw'
        ].join(';');
        document.body.appendChild(hudElement);
    }

    function updateHUD(status, detail) {
        if (!hudElement || !document.getElementById('sniper-hud')) initHUD();
        const modeStr = CONFIG.DRY_RUN
            ? '<span style="color:#ffcc00;">[DRY_RUN]</span>'
            : '<span style="color:#ff3366;">[正式模式]</span>';
        hudElement.innerHTML =
            '<div><b>⚡ MOMO 搶購助手 v1.2.1</b> ' + modeStr + '</div>' +
            '<div>狀態: <span style="color:#fff;">' + status + '</span></div>' +
            '<div>時差校正: ' + serverTimeOffset + ' ms</div>' +
            (detail ? '<div style="color:#aaa;">' + detail + '</div>' : '');
    }

    function alertHUD(msg, detail) {
        updateHUD('⚠️ ' + msg, detail || '請人工接管');
        if (hudElement) hudElement.style.border = '2px solid #ff0055';
        document.title = '⚠️ ' + msg;
    }

    // ==================== 對時 ====================
    async function sampleServerTime() {
        const startTime = Date.now();
        const response = await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
        const endTime = Date.now();
        const serverDateStr = response.headers.get('Date');
        if (!serverDateStr) return null;
        const rtt = endTime - startTime;
        const serverTime = new Date(serverDateStr).getTime() + Math.floor(rtt / 2);
        return { rtt, offset: serverTime - endTime };
    }

    async function syncServerTime(samples) {
        let best = null;
        for (let i = 0; i < samples; i++) {
            try {
                const s = await sampleServerTime();
                if (s && (!best || s.rtt < best.rtt)) best = s;
            } catch (e) { /* 單次採樣失敗可容忍 */ }
        }
        if (best) {
            serverTimeOffset = best.offset;
            console.log('[搶購助手] 對時完成 offset=' + serverTimeOffset + 'ms (RTT ' + best.rtt + 'ms)');
        } else {
            console.warn('[搶購助手] 對時全數失敗，採用本機時間');
        }
    }

    // ==================== 跨頁狀態 ====================
    const SessionManager = {
        set(goodsId) { GM_setValue(KEY_SESSION, { goodsId: goodsId, ts: Date.now() }); },
        get() {
            const data = GM_getValue(KEY_SESSION, null);
            if (!data) return null;
            if (Date.now() - data.ts > SESSION_TTL_MS) { this.clear(); return null; }
            return data;
        },
        clear() { GM_deleteValue(KEY_SESSION); }
    };

    const ReloadState = {
        get() {
            const s = GM_getValue(KEY_RELOAD_STATE, null);
            if (!s || Date.now() - s.ts > RELOAD_STATE_TTL) return null;
            return s;
        },
        save(count) { GM_setValue(KEY_RELOAD_STATE, { count: count, offset: serverTimeOffset, ts: Date.now() }); },
        clear() { GM_deleteValue(KEY_RELOAD_STATE); }
    };

    // ==================== 風險偵測 ====================
    function detectBlocker() {
        if (/login/i.test(window.location.href)) return '被導向登入頁，請手動登入';
        const captcha = document.querySelector(
            '[class*="captcha" i], [id*="captcha" i], iframe[src*="captcha" i], iframe[src*="recaptcha" i]');
        if (captcha && isVisible(captcha)) return '出現驗證碼，請人工完成';
        return null;
    }

    // ==================== 商品頁 ====================
    async function handleGoodsPage() {
        initHUD();

        const targetTimestamp = new Date(CONFIG.TARGET_TIME).getTime();
        if (isNaN(targetTimestamp)) {
            alertHUD('TARGET_TIME 格式無效', '請使用 2026-08-15T12:00:00+08:00 格式');
            return;
        }

        const reloadState = ReloadState.get();
        let reloadCount = 0;

        if (reloadState) {
            // reload 回來：直接沿用先前 offset，立即進入衝刺，不做阻塞式對時
            serverTimeOffset = reloadState.offset;
            reloadCount = reloadState.count;
            updateHUD('衝刺段', 'Reload #' + reloadCount + ' 完成，進入高頻監聽');
            syncServerTime(1); // 背景單次微調，不 await
        } else {
            updateHUD('校正伺服器時間中...');
            await syncServerTime(5);
        }

        startMainLoop(targetTimestamp, reloadCount);
    }

    function startMainLoop(targetTimestamp, reloadCount) {
        let sprintStartAt = null;   // 衝刺段起點（本機時間）
        let verifying = false;      // 點擊後驗證窗口進行中
        let lastResyncAt = Date.now();
        const loadedAfterTarget = getAccurateNow() >= targetTimestamp; // 開賣後才載入 → DOM 已是新的，免 reload

        const mainTimer = managedInterval(() => {
            if (verifying) return;

            const blocked = detectBlocker();
            if (blocked) { alertHUD(blocked); return; }

            const now = getAccurateNow();
            const timeLeft = targetTimestamp - now;

            if (timeLeft > 60000) {
                updateHUD('待機中', '距離開賣 ' + Math.floor(timeLeft / 1000) + ' 秒');
                if (Date.now() - lastResyncAt > 5 * 60 * 1000) { // 每 5 分鐘重新對時
                    lastResyncAt = Date.now();
                    syncServerTime(3);
                }
                return;
            }

            if (timeLeft > CONFIG.RELOAD_ADVANCE_MS) {
                updateHUD('就位倒數', 'T-' + (timeLeft / 1000).toFixed(1) + 's（對時已鎖定）');
                return;
            }

            // T-2s：單次 reload（開賣後才載入的頁面 DOM 已新鮮，跳過）
            if (reloadCount === 0 && !loadedAfterTarget) {
                ReloadState.save(1);
                updateHUD('衝刺段', '執行開賣 Reload...');
                clearInterval(mainTimer);
                location.reload();
                return;
            }

            // ---- 衝刺段 ----
            if (sprintStartAt === null) sprintStartAt = Date.now();

            if (Date.now() - sprintStartAt > CONFIG.SPRINT_TIMEOUT_MS) {
                clearInterval(mainTimer);
                ReloadState.clear();
                alertHUD('衝刺逾時', '超過 ' + (CONFIG.SPRINT_TIMEOUT_MS / 1000) + 's 未搶到，請人工接管');
                return;
            }

            updateHUD('衝刺段', '高頻監聽中... (' + ((Date.now() - sprintStartAt) / 1000).toFixed(1) + 's)');

            const buyBtn = findButton(BUY_WHITELIST, BUY_BLACKLIST, document);
            if (buyBtn) {
                verifying = true;
                triggerSyntheticClick(buyBtn);
                verifyClick(buyBtn, (ok) => {
                    if (ok) {
                        clearInterval(mainTimer);
                        ReloadState.clear();
                        onBuyClickVerified();
                    } else {
                        verifying = false; // 點擊無效，繼續重試
                    }
                });
                return;
            }

            // 沒有可買按鈕：等待一段時間後帶抖動重試 reload
            if (reloadCount < CONFIG.MAX_RETRY_RELOADS &&
                Date.now() - sprintStartAt > CONFIG.RETRY_RELOAD_AFTER_MS) {
                const jitter = 300 + Math.floor(Math.random() * 500);
                updateHUD('衝刺段', '未見開賣按鈕，' + jitter + 'ms 後重試 Reload #' + (reloadCount + 1));
                clearInterval(mainTimer);
                managedTimeout(() => {
                    ReloadState.save(reloadCount + 1);
                    location.reload();
                }, jitter);
            }
        }, CONFIG.CHECK_INTERVAL);
    }

    // 點擊後驗證：URL 跳轉 / Drawer 出現 / 購物車徽章變化，任一成立即成功
    function verifyClick(clickedBtn, done) {
        const hrefBefore = window.location.href;
        const badgeBefore = getCartBadgeCount();
        updateHUD('驗證窗口', '確認點擊是否生效...');

        managedTimeout(() => {
            const urlChanged = window.location.href !== hrefBefore;
            const drawerVisible = isDrawerOpen();
            const badgeChanged = getCartBadgeCount() !== badgeBefore;
            done(urlChanged || drawerVisible || badgeChanged);
        }, CONFIG.VERIFY_WINDOW_MS);
    }

    function getCartBadgeCount() {
        const badge = document.querySelector('[class*="cartNum" i], [class*="cart_num" i], [class*="badge" i]');
        return badge ? badge.textContent.trim() : '';
    }

    function isDrawerOpen() {
        // 常見 drawer/彈層特徵：疊在最上層的可見容器
        const candidates = document.querySelectorAll(
            '[class*="drawer" i], [class*="popup" i], [class*="modal" i], [class*="layer" i], [class*="sheet" i]');
        return Array.from(candidates).some(isVisible);
    }

    function onBuyClickVerified() {
        const goodsId = new URLSearchParams(window.location.search).get('i_code') || 'unknown';
        SessionManager.set(goodsId); // 驗證成功後才設 flag
        updateHUD('點擊已生效', '監聽規格 Drawer 中...');
        watchDrawer();
    }

    // ==================== Drawer 規格選擇 ====================
    // MutationObserver（childList + attributes）+ 200ms 輪詢雙保險，
    // 涵蓋「動態插入」與「預先渲染只切換顯示」兩種實作
    function watchDrawer() {
        let handled = false;

        const tryHandle = () => {
            if (handled) return;
            if (!isDrawerOpen()) return;
            const drawer = Array.from(document.querySelectorAll(
                '[class*="drawer" i], [class*="popup" i], [class*="modal" i], [class*="layer" i], [class*="sheet" i]'
            )).find(isVisible);
            if (!drawer) return;
            handled = true;
            observer.disconnect();
            clearInterval(pollTimer);
            handleDrawer(drawer);
        };

        const observer = new MutationObserver(tryHandle);
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
        addCleanup(() => observer.disconnect());

        const pollTimer = managedInterval(tryHandle, 200);

        managedTimeout(() => {
            if (handled) return;
            observer.disconnect();
            clearInterval(pollTimer);
            // 3 秒無 drawer：視為無規格商品、已直接進入下一頁（URL 跳轉由結帳頁腳本接手）
            updateHUD('未偵測到規格層', '假設無規格，等待頁面跳轉...');
        }, 3000);
    }

    function handleDrawer(drawer) {
        updateHUD('規格層已開啟', '自動選擇規格中...');

        // 1. 選規格：優先關鍵字 → 第一個可選
        const options = Array.from(drawer.querySelectorAll('li, button, a, label, span[role="button"]'))
            .filter(el => isClickable(el) && el.textContent.trim().length > 0 && el.textContent.trim().length <= 20);
        let picked = null;
        for (const pref of CONFIG.PREFERRED_SPEC) {
            picked = options.find(el => el.textContent.includes(pref));
            if (picked) break;
        }
        if (!picked && options.length > 0) picked = options[0];
        if (picked) triggerSyntheticClick(picked);

        // 2. 數量（>1 時點擊「+」）
        if (CONFIG.QTY > 1) {
            const plusBtn = Array.from(drawer.querySelectorAll('a, button, span'))
                .find(el => el.textContent.trim() === '+' && isClickable(el));
            if (plusBtn) for (let i = 1; i < CONFIG.QTY; i++) triggerSyntheticClick(plusBtn);
        }

        // 3. 等待 re-render 後點確認（400ms，較 100ms 保守；找不到再重試兩次）
        let attempts = 0;
        const confirmTimer = managedInterval(() => {
            attempts++;
            const confirmBtn = findButton(DRAWER_CONFIRM, BUY_BLACKLIST, drawer);
            if (confirmBtn) {
                clearInterval(confirmTimer);
                triggerSyntheticClick(confirmBtn);
                updateHUD('已送出規格確認', '等待進入結帳頁...');
            } else if (attempts >= 3) {
                clearInterval(confirmTimer);
                alertHUD('找不到規格確認按鈕', '請手動點擊確定');
            }
        }, 400);
    }

    // ==================== 結帳頁 ====================
    function handleCartPage() {
        initHUD();

        const session = SessionManager.get();
        if (!session) {
            updateHUD('守門攔截', '無有效搶購 Session，不執行自動化');
            return;
        }
        if (!CONFIG.AUTO_SUBMIT_ORDER && !CONFIG.DRY_RUN) return;

        updateHUD('自動結帳流程', 'Session OK (Goods: ' + session.goodsId + ')');
        let finished = false;

        const timeoutId = managedTimeout(() => {
            if (finished) return;
            clearInterval(cartTimer);
            alertHUD('結帳逾時', '超過 ' + (CONFIG.CART_TIMEOUT_MS / 1000) + ' 秒，請人工接管');
        }, CONFIG.CART_TIMEOUT_MS);

        const cartTimer = managedInterval(() => {
            if (finished) return;

            const blocked = detectBlocker();
            if (blocked) { alertHUD(blocked); return; }

            // 條款勾選（白名單制）
            document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                if (cb.checked) return;
                const idName = (cb.id || '') + '|' + (cb.name || '');
                const labelText = cb.closest('label') ? cb.closest('label').textContent :
                                  (cb.parentNode ? cb.parentNode.textContent : '');
                if (/agree|term|policy/i.test(idName) || /我已閱讀並同意|已閱讀且同意/.test(labelText)) {
                    triggerSyntheticClick(cb);
                }
            });

            const finalBtn = findButton(CHECKOUT_WHITELIST, CHECKOUT_BLACKLIST, document);
            if (!finalBtn) return;

            if (CONFIG.DRY_RUN) {
                finished = true;
                clearInterval(cartTimer);
                clearTimeout(timeoutId);
                finalBtn.style.border = '4px solid #ff0055';
                finalBtn.style.boxShadow = '0 0 15px #ff0055';
                updateHUD('🛑 DRY_RUN 完成', '已鎖定最終按鈕（未送出）。確認無誤後將 DRY_RUN 改為 false');
            } else {
                finished = true;
                clearInterval(cartTimer);
                clearTimeout(timeoutId);
                updateHUD('🚀 送出訂單！');
                triggerSyntheticClick(finalBtn);
                SessionManager.clear();
            }
        }, 50);
    }

    // ==================== 路由（含 SPA 導航支援） ====================
    function route() {
        runCleanup();
        const url = window.location.href;
        if (url.includes('goods.momo')) {
            handleGoodsPage();
        } else if (/cart|checkout|order/i.test(url)) {
            handleCartPage();
        }
        // 其他頁面：不動作（@match 涵蓋全站，由此處決定行為）
    }

    function hookSpaNavigation() {
        const fire = () => setTimeout(route, 50);
        ['pushState', 'replaceState'].forEach(fn => {
            const orig = history[fn];
            history[fn] = function () {
                const ret = orig.apply(this, arguments);
                fire();
                return ret;
            };
        });
        window.addEventListener('popstate', fire);
    }

    hookSpaNavigation();
    route();

})();
