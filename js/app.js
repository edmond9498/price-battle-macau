/**
 * 澳門超市格價王 - 主控制器（極簡三頁 iPhone PWA）
 */

import {
  ALL_STORES,
  ITEM_CATEGORIES,
  MACAU_STORE_GROUPS,
  PROMO_TYPES,
  UNIT_OPTIONS,
  getCurrentStore,
  loadSettings,
  saveSettings,
  setCurrentStore,
} from './config.js';
import {
  calculateEffectivePrice,
  calculateStandardUnitPrice,
  evaluatePriceVerdict,
  findBestMatchingItem,
  formatMop,
  normalizeText,
  parseSpecSummary,
} from './price-utils.js';
import { compressLabelImage } from './image-utils.js';
import {
  analyzeShelfLabel,
  clearAuthSession,
  fetchBootstrap,
  getAuthSession,
  getCachedBootstrap,
  loginWithGoogleIdToken,
  promoteOnlineDealToVerified,
  submitPriceRecord,
  toggleFavoriteItem,
} from './api.js';
import { renderGoogleSignInButton, signOutGoogle } from './auth.js';

const state = {
  items: [],
  dailyReports: [],
  syncedAt: '',
  activeTab: 'search',
  searchQuery: '',
  activeCategory: '全部',
  currentStore: getCurrentStore(),
  activePromoType: 'single',
  selectedReportDate: '',
  selectedReportStore: '全部',
  modalItemId: null,
};

const els = {};

document.addEventListener('DOMContentLoaded', init);

function init() {
  cacheElements();
  registerServiceWorker();
  renderStaticControls();
  bindEvents();
  bootApplication();
}

function cacheElements() {
  const ids = [
    'auth-screen',
    'app-shell',
    'btn-enter-demo',
    'auth-config-form',
    'auth-gas-url',
    'auth-client-id',
    'google-signin-container',
    'auth-status-msg',
    'mode-badge',
    'btn-sync',
    'btn-open-settings',
    'search-input',
    'btn-clear-search',
    'category-pills',
    'search-summary-bar',
    'items-list',
    'active-store-pill',
    'store-selector-groups',
    'custom-store-wrap',
    'custom-store-input',
    'input-camera',
    'input-gallery',
    'ocr-preview-wrap',
    'ocr-preview-img',
    'ocr-status-box',
    'verdict-banner',
    'price-form',
    'form-matched-item',
    'form-name',
    'form-category',
    'form-spec',
    'form-total-amount',
    'form-unit',
    'promo-type-pills',
    'form-single-price',
    'wrap-multi-qty',
    'form-multi-qty',
    'wrap-multi-total',
    'form-multi-total',
    'wrap-buy-qty',
    'form-buy-qty',
    'wrap-free-qty',
    'form-free-qty',
    'wrap-member-price',
    'form-member-price',
    'form-effective-price',
    'form-promo-condition',
    'unit-price-preview',
    'form-notes',
    'form-input-method',
    'btn-reset-form',
    'btn-submit-price',
    'report-meta',
    'report-date-select',
    'report-plain-summary',
    'report-alerts-list',
    'report-store-filters',
    'report-summaries-list',
    'nav-alert-dot',
    'item-modal',
    'modal-item-title',
    'modal-item-subtitle',
    'modal-item-body',
    'btn-close-item-modal',
    'btn-record-this-item',
    'settings-modal',
    'btn-close-settings',
    'settings-account-box',
    'settings-form',
    'settings-gas-url',
    'settings-client-id',
    'btn-switch-mode',
    'btn-logout',
    'toast',
  ];
  for (const id of ids) {
    els[id] = document.getElementById(id);
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal in unsupported environments
    });
  }
}

function renderStaticControls() {
  // 分類膠囊
  const categories = ['全部', '⭐ 常買收藏', ...ITEM_CATEGORIES];
  els['category-pills'].innerHTML = categories
    .map(
      (cat) =>
        `<button type="button" class="pill ${cat === state.activeCategory ? 'active' : ''}" data-category="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    )
    .join('');

  // 表單分類與單位下拉
  els['form-category'].innerHTML = ITEM_CATEGORIES.map(
    (cat) => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`
  ).join('');

  els['form-unit'].innerHTML = UNIT_OPTIONS.map(
    (u) => `<option value="${escapeHtml(u.value)}">${escapeHtml(u.label)}</option>`
  ).join('');

  // 優惠模式膠囊
  els['promo-type-pills'].innerHTML = PROMO_TYPES.map(
    (p) =>
      `<button type="button" class="store-chip ${p.id === state.activePromoType ? 'active' : ''}" data-promo-type="${p.id}">${escapeHtml(p.label)}</button>`
  ).join('');

  renderStoreSelector();
}

function renderStoreSelector() {
  const isPreset = ALL_STORES.includes(state.currentStore);
  const selectedKey = isPreset ? state.currentStore : '其他店舖';

  els['active-store-pill'].textContent = state.currentStore;
  els['store-selector-groups'].innerHTML = MACAU_STORE_GROUPS.map(
    (group) => `
      <div class="store-group-row">
        <span class="store-group-label">${escapeHtml(group.label)}</span>
        ${group.stores
          .map(
            (store) =>
              `<button type="button" class="store-chip ${store === selectedKey ? 'active' : ''}" data-store="${escapeHtml(store)}">${escapeHtml(store)}</button>`
          )
          .join('')}
      </div>
    `
  ).join('');

  if (selectedKey === '其他店舖') {
    els['custom-store-wrap'].hidden = false;
    if (!isPreset) els['custom-store-input'].value = state.currentStore;
  } else {
    els['custom-store-wrap'].hidden = true;
  }
}

function bindEvents() {
  // 登入頁按鈕
  els['btn-enter-demo'].addEventListener('click', () => {
    saveSettings({ demoMode: true });
    enterMainApp();
    showToast('已開啟澳門格價 Demo 預覽模式');
  });

  els['auth-config-form'].addEventListener('submit', (e) => {
    e.preventDefault();
    const gasUrl = els['auth-gas-url'].value.trim();
    const googleClientId = els['auth-client-id'].value.trim();
    saveSettings({ gasUrl, googleClientId, demoMode: false });
    mountGoogleSignIn();
    showToast('已儲存連線設定');
  });

  // 頂部同步與設定
  els['btn-sync'].addEventListener('click', () => syncFromBackend(true));
  els['btn-open-settings'].addEventListener('click', openSettingsModal);
  els['btn-close-settings'].addEventListener('click', () => (els['settings-modal'].hidden = true));

  els['settings-form'].addEventListener('submit', (e) => {
    e.preventDefault();
    saveSettings({
      gasUrl: els['settings-gas-url'].value.trim(),
      googleClientId: els['settings-client-id'].value.trim(),
    });
    els['settings-modal'].hidden = true;
    showToast('已更新連線設定');
  });

  els['btn-switch-mode'].addEventListener('click', () => {
    const settings = loadSettings();
    if (settings.demoMode) {
      saveSettings({ demoMode: false });
      els['settings-modal'].hidden = true;
      bootApplication();
    } else {
      saveSettings({ demoMode: true });
      els['settings-modal'].hidden = true;
      enterMainApp();
      showToast('已切換至 Demo 預覽模式');
    }
  });

  els['btn-logout'].addEventListener('click', () => {
    clearAuthSession();
    signOutGoogle();
    els['settings-modal'].hidden = true;
    showAuthScreen();
    showToast('已安全登出 Google 帳號');
  });

  // 底部三頁導航
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 查價頁搜尋與分類
  els['search-input'].addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    els['btn-clear-search'].hidden = !state.searchQuery;
    renderItemsList();
  });

  els['btn-clear-search'].addEventListener('click', () => {
    state.searchQuery = '';
    els['search-input'].value = '';
    els['btn-clear-search'].hidden = true;
    renderItemsList();
    els['search-input'].focus();
  });

  els['category-pills'].addEventListener('click', (e) => {
    const btn = e.target.closest('[data-category]');
    if (!btn) return;
    state.activeCategory = btn.dataset.category;
    els['category-pills'].querySelectorAll('.pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.category === state.activeCategory);
    });
    renderItemsList();
  });

  // 店舖記憶開關
  els['store-selector-groups'].addEventListener('click', (e) => {
    const chip = e.target.closest('[data-store]');
    if (!chip) return;
    const picked = chip.dataset.store;
    if (picked === '其他店舖') {
      els['custom-store-wrap'].hidden = false;
      const customName = els['custom-store-input'].value.trim() || '其他店舖';
      state.currentStore = customName;
    } else {
      state.currentStore = picked;
      setCurrentStore(picked);
    }
    renderStoreSelector();
    updateLiveVerdict();
  });

  els['custom-store-input'].addEventListener('input', (e) => {
    const name = e.target.value.trim() || '其他店舖';
    state.currentStore = name;
    setCurrentStore(name);
    els['active-store-pill'].textContent = name;
    updateLiveVerdict();
  });

  // 拍照 / 相簿辨識
  els['input-camera'].addEventListener('change', handleLabelPhotoSelected);
  els['input-gallery'].addEventListener('change', handleLabelPhotoSelected);

  // 報價表單連動
  els['form-matched-item'].addEventListener('change', () => {
    const itemId = els['form-matched-item'].value;
    if (itemId) {
      const found = state.items.find((i) => i.itemId === itemId);
      if (found) {
        els['form-name'].value = found.name || '';
        els['form-category'].value = found.category || '其他';
        els['form-spec'].value = found.spec || '';
        els['form-total-amount'].value = found.totalAmount || '';
        els['form-unit'].value = found.unit || '個';
      }
    }
    updateUnitPricePreview();
    updateLiveVerdict();
  });

  els['form-name'].addEventListener('blur', () => {
    if (!els['form-matched-item'].value && els['form-name'].value.trim()) {
      const autoMatch = findBestMatchingItem(els['form-name'].value, els['form-spec'].value, state.items);
      if (autoMatch) {
        els['form-matched-item'].value = autoMatch.itemId;
        updateLiveVerdict();
      }
    }
  });

  els['form-spec'].addEventListener('blur', () => {
    if (!els['form-total-amount'].value && els['form-spec'].value.trim()) {
      const parsed = parseSpecSummary(els['form-spec'].value);
      if (parsed.totalAmount) {
        els['form-total-amount'].value = parsed.totalAmount;
        els['form-unit'].value = parsed.unit;
        updateUnitPricePreview();
      }
    }
  });

  els['promo-type-pills'].addEventListener('click', (e) => {
    const btn = e.target.closest('[data-promo-type]');
    if (!btn) return;
    setPromoType(btn.dataset.promoType);
    recalcEffectiveFromInputs();
  });

  [
    'form-single-price',
    'form-multi-qty',
    'form-multi-total',
    'form-buy-qty',
    'form-free-qty',
    'form-member-price',
  ].forEach((id) => {
    els[id].addEventListener('input', recalcEffectiveFromInputs);
  });

  ['form-effective-price', 'form-total-amount', 'form-unit'].forEach((id) => {
    els[id].addEventListener('input', () => {
      updateUnitPricePreview();
      updateLiveVerdict();
    });
  });

  els['btn-reset-form'].addEventListener('click', resetPriceForm);
  els['price-form'].addEventListener('submit', handlePriceFormSubmit);

  // 日報日期與篩選
  els['report-date-select'].addEventListener('change', (e) => {
    state.selectedReportDate = e.target.value;
    state.selectedReportStore = '全部';
    renderDailyReport();
  });

  // 商品詳情 Bottom Sheet
  els['btn-close-item-modal'].addEventListener('click', () => (els['item-modal'].hidden = true));
  els['item-modal'].addEventListener('click', (e) => {
    if (e.target === els['item-modal']) els['item-modal'].hidden = true;
  });
  els['settings-modal'].addEventListener('click', (e) => {
    if (e.target === els['settings-modal']) els['settings-modal'].hidden = true;
  });

  els['btn-record-this-item'].addEventListener('click', () => {
    const item = state.items.find((i) => i.itemId === state.modalItemId);
    els['item-modal'].hidden = true;
    if (item) {
      prefillRecordFormForItem(item);
      switchTab('record');
    }
  });
}

function bootApplication() {
  const settings = loadSettings();
  const session = getAuthSession();

  if (settings.demoMode || (settings.gasUrl && session?.sessionToken)) {
    enterMainApp();
  } else {
    showAuthScreen();
  }
}

function showAuthScreen() {
  const settings = loadSettings();
  els['auth-gas-url'].value = settings.gasUrl || '';
  els['auth-client-id'].value = settings.googleClientId || '';
  els['auth-status-msg'].textContent = '';
  els['app-shell'].hidden = true;
  els['auth-screen'].hidden = false;
  mountGoogleSignIn();
}

function mountGoogleSignIn() {
  const settings = loadSettings();
  renderGoogleSignInButton(
    els['google-signin-container'],
    settings.googleClientId,
    async (idToken) => {
      if (!loadSettings().gasUrl) {
        els['auth-status-msg'].textContent = '請先填寫 Google Apps Script 網址並按「儲存連線設定」。';
        return;
      }
      els['auth-status-msg'].textContent = '正在向 Google Sheets 驗證白名單帳號...';
      try {
        await loginWithGoogleIdToken(idToken);
        els['auth-status-msg'].textContent = '';
        enterMainApp();
        showToast('Google 白名單驗證成功！');
      } catch (err) {
        els['auth-status-msg'].textContent = `登入被拒絕：${err.message}`;
      }
    },
    (err) => {
      els['auth-status-msg'].textContent = err.message;
    }
  );
}

async function enterMainApp() {
  const settings = loadSettings();
  els['auth-screen'].hidden = true;
  els['app-shell'].hidden = false;

  els['mode-badge'].textContent = settings.demoMode ? 'Demo 預覽' : 'Google Sheets 同步';
  els['mode-badge'].classList.toggle('live', !settings.demoMode);

  // 0 毫秒先從本機快取渲染，避免超市地庫等 loading
  if (!settings.demoMode) {
    const cached = getCachedBootstrap();
    if (cached?.items) {
      applyBootstrapData(cached);
    }
  }

  await syncFromBackend(false);
}

async function syncFromBackend(showSuccessToast = false) {
  els['btn-sync'].disabled = true;
  try {
    const data = await fetchBootstrap();
    applyBootstrapData(data);
    if (showSuccessToast) {
      showToast('已同步最新 Google Sheets 資料');
    }
  } catch (err) {
    if (err.code === 'UNAUTHORIZED') {
      showAuthScreen();
      showToast('登入憑證已過期，請重新登入 Google');
    } else {
      showToast(`同步失敗（目前顯示本機快取）：${err.message}`);
    }
  } finally {
    els['btn-sync'].disabled = false;
  }
}

function applyBootstrapData(data) {
  state.items = Array.isArray(data?.items) ? data.items : [];
  state.dailyReports = Array.isArray(data?.dailyReports) ? data.dailyReports : [];
  state.syncedAt = data?.syncedAt || '';

  if (state.dailyReports.length > 0 && !state.selectedReportDate) {
    state.selectedReportDate = state.dailyReports[0].date;
  }

  renderItemsList();
  renderMatchedItemSelect();
  renderDailyReport();
  updateNavAlertBadge();
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* ==================== 分頁 1：極速查價 ==================== */

function renderItemsList() {
  const query = normalizeText(state.searchQuery);
  const filtered = state.items.filter((item) => {
    if (state.activeCategory === '⭐ 常買收藏' && !item.favorite) return false;
    if (
      state.activeCategory !== '全部' &&
      state.activeCategory !== '⭐ 常買收藏' &&
      item.category !== state.activeCategory
    ) {
      return false;
    }
    if (!query) return true;
    const hay = normalizeText(
      `${item.name} ${item.spec} ${item.category} ${item.lowestStore} ${item.onlinePromoInfo || ''}`
    );
    return hay.includes(query);
  });

  // 收藏置頂，其次按名稱排序
  filtered.sort((a, b) => {
    if (Boolean(b.favorite) !== Boolean(a.favorite)) return b.favorite ? 1 : -1;
    const aHasDeal = hasLowerOnlineDeal(a) ? 1 : 0;
    const bHasDeal = hasLowerOnlineDeal(b) ? 1 : 0;
    if (bHasDeal !== aHasDeal) return bHasDeal - aHasDeal;
    return String(a.name).localeCompare(String(b.name), 'zh-Hant');
  });

  const favCount = state.items.filter((i) => i.favorite).length;
  els['search-summary-bar'].innerHTML = `
    <span>顯示 ${filtered.length} / ${state.items.length} 項貨品（⭐ 收藏 ${favCount}）</span>
    <span>點貨品看全澳橫向比價</span>
  `;

  if (filtered.length === 0) {
    els['items-list'].innerHTML = `
      <div class="empty-state">
        <p>找不到符合「${escapeHtml(state.searchQuery || state.activeCategory)}」的貨品</p>
        <button type="button" class="btn btn-primary btn-sm" id="btn-empty-add">📷 立即拍照或手動新增</button>
      </div>
    `;
    const btn = document.getElementById('btn-empty-add');
    if (btn) {
      btn.addEventListener('click', () => {
        resetPriceForm();
        if (state.searchQuery) els['form-name'].value = state.searchQuery;
        switchTab('record');
      });
    }
    return;
  }

  els['items-list'].innerHTML = filtered.map(renderItemCardHtml).join('');

  // 綁定卡片點擊與收藏按鈕
  els['items-list'].querySelectorAll('.item-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.fav-btn')) return;
      openItemDetailModal(card.dataset.itemId);
    });
  });

  els['items-list'].querySelectorAll('.fav-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.itemId;
      const target = state.items.find((i) => i.itemId === id);
      if (!target) return;
      const nextVal = !target.favorite;
      target.favorite = nextVal;
      renderItemsList();
      try {
        await toggleFavoriteItem(id, nextVal);
        showToast(nextVal ? '已加入常買收藏 ⭐' : '已取消收藏');
      } catch (err) {
        target.favorite = !nextVal;
        renderItemsList();
        showToast(`更新收藏失敗：${err.message}`);
      }
    });
  });
}

function hasLowerOnlineDeal(item) {
  return (
    Number.isFinite(Number(item.onlinePromoPrice)) &&
    Number(item.onlinePromoPrice) > 0 &&
    Number(item.lowestPrice) > 0 &&
    Number(item.onlinePromoPrice) < Number(item.lowestPrice)
  );
}

function renderItemCardHtml(item) {
  const onlineBeaten = hasLowerOnlineDeal(item);
  const onlineBanner = item.onlinePromoInfo
    ? `<div class="online-deal-strip ${onlineBeaten ? 'beaten' : ''}">
         <span>${onlineBeaten ? '🔥 網上發現更低價：' : '💡 網上最新特價：'}${escapeHtml(item.onlinePromoInfo)}</span>
       </div>`
    : '';

  return `
    <article class="item-card" data-item-id="${escapeHtml(item.itemId)}">
      <div class="item-card-top">
        <div class="item-title-wrap">
          <h3 class="item-name">${escapeHtml(item.name)}</h3>
          <div class="item-meta">
            <span class="tag-chip">${escapeHtml(item.category || '其他')}</span>
            ${item.spec ? `<span>${escapeHtml(item.spec)}</span>` : ''}
            ${item.lowestUpdatedAt ? `<span>· ${escapeHtml(item.lowestUpdatedAt)}</span>` : ''}
          </div>
        </div>
        <button type="button" class="fav-btn ${item.favorite ? 'active' : ''}" data-item-id="${escapeHtml(item.itemId)}" aria-label="切換常買收藏">
          ${item.favorite ? '★' : '☆'}
        </button>
      </div>

      <div class="price-row">
        <div class="lowest-price-group">
          <span class="lowest-price">${formatMop(item.lowestPrice)}</span>
          <span class="store-badge">${escapeHtml(item.lowestStore || '未記錄')}</span>
          ${item.lowestCondition && item.lowestCondition !== '單件價' ? `<span class="condition-badge">${escapeHtml(item.lowestCondition)}</span>` : ''}
        </div>
        <span class="unit-price-text">${escapeHtml(item.unitPriceLabel || '')}</span>
      </div>
      ${onlineBanner}
    </article>
  `;
}

function openItemDetailModal(itemId) {
  const item = state.items.find((i) => i.itemId === itemId);
  if (!item) return;
  state.modalItemId = itemId;

  els['modal-item-title'].textContent = item.name;
  els['modal-item-subtitle'].textContent = `${item.category || '其他'} · ${item.spec || '未標規格'} · 實測最低 ${formatMop(item.lowestPrice)}（${item.lowestStore || '--'}）`;

  const matrix = item.storeMatrix || {};
  const recordedEntries = Object.entries(matrix)
    .filter(([, v]) => v && Number(v.price) > 0)
    .sort((a, b) => Number(a[1].price) - Number(b[1].price));
  const minPrice = recordedEntries.length > 0 ? Number(recordedEntries[0][1].price) : null;

  const matrixHtml =
    recordedEntries.length > 0
      ? `<div class="matrix-grid">
          ${recordedEntries
            .map(([store, info]) => {
              const isMin = minPrice !== null && Math.abs(Number(info.price) - minPrice) <= 0.01;
              return `
                <div class="matrix-cell ${isMin ? 'cheapest' : ''}">
                  <div class="matrix-store">
                    <span>${escapeHtml(store)}</span>
                    <span>${isMin ? '🏆 最平' : ''}</span>
                  </div>
                  <div class="matrix-price">${formatMop(info.price)}</div>
                  <div class="matrix-meta">${escapeHtml(info.condition || '單件價')} · ${escapeHtml(info.updatedAt || '')}</div>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '<p class="helper-text">暫未有各店橫向報價紀錄。</p>';

  const onlineHtml = item.onlinePromoInfo
    ? `<div class="online-deal-strip ${hasLowerOnlineDeal(item) ? 'beaten' : ''}">
        <span>🌐 雙軌網上特價提示：${escapeHtml(item.onlinePromoInfo)}</span>
      </div>`
    : '';

  const history = Array.isArray(item.history) ? item.history.slice(0, 8) : [];
  const historyHtml =
    history.length > 0
      ? `<div class="history-list">
          ${history
            .map(
              (h) => `
              <div class="history-row">
                <div>
                  <strong>${escapeHtml(h.store)}</strong>
                  <span class="tag-chip">${escapeHtml(h.condition || '單件價')}</span>
                  <div class="matrix-meta">${escapeHtml(h.date || '')} · ${escapeHtml(h.source || '')}</div>
                </div>
                <strong>${formatMop(h.effectivePrice)}</strong>
              </div>
            `
            )
            .join('')}
        </div>`
      : '<p class="helper-text">暫無歷史流水紀錄。</p>';

  els['modal-item-body'].innerHTML = `
    ${onlineHtml}
    <div>
      <div class="field-label" style="margin-bottom:8px;">🏪 各超市／藥房橫向比價表</div>
      ${matrixHtml}
    </div>
    <div>
      <div class="field-label" style="margin-bottom:8px;">🕒 近期價格歷史流水帳</div>
      ${historyHtml}
    </div>
  `;

  els['item-modal'].hidden = false;
}

/* ==================== 分頁 2：拍照與手動報價 ==================== */

function renderMatchedItemSelect() {
  const currentVal = els['form-matched-item'].value;
  const options = state.items
    .map(
      (i) =>
        `<option value="${escapeHtml(i.itemId)}">${escapeHtml(i.name)}${i.spec ? ` (${escapeHtml(i.spec)})` : ''} — 最低 ${formatMop(i.lowestPrice)}@${escapeHtml(i.lowestStore)}</option>`
    )
    .join('');

  els['form-matched-item'].innerHTML = `<option value="">＋ 新增為全新總本貨品</option>${options}`;
  if (currentVal) els['form-matched-item'].value = currentVal;
}

function setPromoType(typeId) {
  state.activePromoType = typeId;
  els['promo-type-pills'].querySelectorAll('.store-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.promoType === typeId);
  });

  els['wrap-multi-qty'].hidden = typeId !== 'multi_total';
  els['wrap-multi-total'].hidden = typeId !== 'multi_total';
  els['wrap-buy-qty'].hidden = typeId !== 'buy_get_free';
  els['wrap-free-qty'].hidden = typeId !== 'buy_get_free';
  els['wrap-member-price'].hidden = typeId !== 'member';
}

function recalcEffectiveFromInputs() {
  const result = calculateEffectivePrice({
    singlePrice: els['form-single-price'].value,
    promoType: state.activePromoType,
    multiBuyQty: els['form-multi-qty'].value,
    multiBuyTotal: els['form-multi-total'].value,
    buyQty: els['form-buy-qty'].value,
    freeQty: els['form-free-qty'].value,
    memberPrice: els['form-member-price'].value,
  });

  if (result.effectivePrice > 0) {
    els['form-effective-price'].value = result.effectivePrice;
  }
  els['form-promo-condition'].value = result.promoCondition;
  updateUnitPricePreview();
  updateLiveVerdict();
}

function updateUnitPricePreview() {
  const label = calculateStandardUnitPrice(
    els['form-effective-price'].value,
    els['form-total-amount'].value,
    els['form-unit'].value
  );
  els['unit-price-preview'].textContent = label
    ? `標準單位價：${label}（自動寫入總本供跨包裝參考）`
    : '標準單位價：填入標準總量即可自動換算每 100g / 100ml';
}

function updateLiveVerdict() {
  const effective = Number(els['form-effective-price'].value);
  const itemId = els['form-matched-item'].value;
  const matched = itemId
    ? state.items.find((i) => i.itemId === itemId)
    : findBestMatchingItem(els['form-name'].value, els['form-spec'].value, state.items);

  const verdict = evaluatePriceVerdict(effective, matched, state.currentStore);
  if (!verdict) {
    els['verdict-banner'].hidden = true;
    return;
  }

  els['verdict-banner'].hidden = false;
  els['verdict-banner'].className = `verdict-banner ${verdict.level}`;
  els['verdict-banner'].innerHTML = `
    <div class="verdict-title">${escapeHtml(verdict.badgeText)}</div>
    <div class="verdict-detail">${escapeHtml(verdict.detailText)}</div>
  `;
}

async function handleLabelPhotoSelected(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  els['ocr-preview-wrap'].hidden = false;
  els['ocr-status-box'].innerHTML = '⏳ 正在壓縮照片並交由 Gemini AI 辨識澳門價錢牌...';

  try {
    const compressed = await compressLabelImage(file);
    els['ocr-preview-img'].src = compressed.dataUrl;
    els['ocr-status-box'].innerHTML = `⏳ 已壓縮至 ${compressed.sizeKb} KB，AI 正在讀取品名、規格與多件折算價...`;

    const itemsSummary = state.items.slice(0, 120).map((i) => ({
      id: i.itemId,
      name: i.name,
      spec: i.spec,
    }));

    const parsed = await analyzeShelfLabel({
      base64: compressed.base64,
      mimeType: compressed.mimeType,
      currentStore: state.currentStore,
      itemsSummary,
    });

    applyOcrResultToForm(parsed);
    els['ocr-status-box'].innerHTML = `✅ AI 辨識完成！請核對下方金額與紅綠燈提示，按一下即可儲存。`;
    showToast('價錢牌辨識完成，已自動填表');
  } catch (err) {
    els['ocr-status-box'].innerHTML = `❌ 辨識失敗：${escapeHtml(err.message)}（你仍可直接於下方手動輸入）`;
    showToast(`辨識失敗：${err.message}`);
  }
}

function applyOcrResultToForm(parsed) {
  if (!parsed) return;

  els['form-name'].value = parsed.name || '';
  els['form-spec'].value = parsed.specText || '';
  if (parsed.category && ITEM_CATEGORIES.includes(parsed.category)) {
    els['form-category'].value = parsed.category;
  }

  if (parsed.totalAmount) {
    els['form-total-amount'].value = parsed.totalAmount;
  } else if (parsed.specText) {
    const specParsed = parseSpecSummary(parsed.specText);
    if (specParsed.totalAmount) {
      els['form-total-amount'].value = specParsed.totalAmount;
      els['form-unit'].value = specParsed.unit;
    }
  }
  if (parsed.unit && ['ml', 'g', '個'].includes(parsed.unit)) {
    els['form-unit'].value = parsed.unit;
  }

  const promoType = parsed.promoType || 'single';
  setPromoType(PROMO_TYPES.some((p) => p.id === promoType) ? promoType : 'single');

  if (parsed.singlePrice) els['form-single-price'].value = parsed.singlePrice;
  if (parsed.multiBuyQty) els['form-multi-qty'].value = parsed.multiBuyQty;
  if (parsed.multiBuyTotal) els['form-multi-total'].value = parsed.multiBuyTotal;
  if (parsed.effectivePrice) els['form-effective-price'].value = parsed.effectivePrice;
  els['form-promo-condition'].value = parsed.promoCondition || '單件價';
  els['form-notes'].value = parsed.notes || '';
  els['form-input-method'].value = '拍照AI辨識';

  // 自動配對現有總本商品
  let matchedId = parsed.matchedItemId || '';
  if (!matchedId) {
    const fuzzy = findBestMatchingItem(parsed.name, parsed.specText, state.items);
    if (fuzzy) matchedId = fuzzy.itemId;
  }
  els['form-matched-item'].value = matchedId;

  updateUnitPricePreview();
  updateLiveVerdict();
}

function prefillRecordFormForItem(item) {
  resetPriceForm();
  els['form-matched-item'].value = item.itemId;
  els['form-name'].value = item.name || '';
  els['form-category'].value = item.category || '其他';
  els['form-spec'].value = item.spec || '';
  els['form-total-amount'].value = item.totalAmount || '';
  els['form-unit'].value = item.unit || '個';
  updateUnitPricePreview();
  updateLiveVerdict();
}

function resetPriceForm() {
  els['price-form'].reset();
  els['form-matched-item'].value = '';
  els['form-input-method'].value = '手動輸入';
  els['form-promo-condition'].value = '單件價';
  els['ocr-preview-wrap'].hidden = true;
  els['verdict-banner'].hidden = true;
  setPromoType('single');
  updateUnitPricePreview();
}

async function handlePriceFormSubmit(e) {
  e.preventDefault();
  const name = els['form-name'].value.trim();
  const effectivePrice = Number(els['form-effective-price'].value);
  if (!name || !Number.isFinite(effectivePrice) || effectivePrice <= 0) {
    showToast('請輸入貨品名稱與有效價格');
    return;
  }

  els['btn-submit-price'].disabled = true;
  els['btn-submit-price'].textContent = '⏳ 正在寫入 Google Sheets...';

  const record = {
    itemId: els['form-matched-item'].value || '',
    name,
    category: els['form-category'].value,
    spec: els['form-spec'].value.trim(),
    totalAmount: els['form-total-amount'].value ? Number(els['form-total-amount'].value) : '',
    unit: els['form-unit'].value,
    store: state.currentStore,
    singlePrice: Number(els['form-single-price'].value) || effectivePrice,
    effectivePrice,
    promoCondition: els['form-promo-condition'].value.trim() || '單件價',
    inputMethod: els['form-input-method'].value || '手動輸入',
    notes: els['form-notes'].value.trim(),
  };

  try {
    const res = await submitPriceRecord(record);
    if (Array.isArray(res?.items)) {
      state.items = res.items;
    } else {
      await syncFromBackend(false);
    }
    renderItemsList();
    renderMatchedItemSelect();
    resetPriceForm();
    showToast(`✅ 已紀錄【${record.store}】${record.name} ${formatMop(record.effectivePrice)}`);
    switchTab('search');
  } catch (err) {
    showToast(`儲存失敗：${err.message}`);
  } finally {
    els['btn-submit-price'].disabled = false;
    els['btn-submit-price'].textContent = '💾 儲存至 Google Sheets';
  }
}

/* ==================== 分頁 3：每日優惠日報 ==================== */

function updateNavAlertBadge() {
  const latest = state.dailyReports[0];
  const count = latest?.lowerPriceAlerts?.length || 0;
  els['nav-alert-dot'].hidden = count <= 0;
  els['nav-alert-dot'].textContent = String(count);
}

function renderDailyReport() {
  if (state.dailyReports.length === 0) {
    els['report-date-select'].innerHTML = '<option value="">暫無日報</option>';
    els['report-plain-summary'].textContent = '尚未收到每日優惠日報。請於 GitHub Actions 啟用定時排程或按「Run workflow」手動生成首份日報。';
    els['report-alerts-list'].innerHTML = '<div class="empty-state">暫無破底價核對紀錄</div>';
    els['report-store-filters'].innerHTML = '';
    els['report-summaries-list'].innerHTML = '<div class="empty-state">暫無各店優惠摘要</div>';
    return;
  }

  els['report-date-select'].innerHTML = state.dailyReports
    .map((r) => `<option value="${escapeHtml(r.date)}">${escapeHtml(r.date)}</option>`)
    .join('');

  const report =
    state.dailyReports.find((r) => r.date === state.selectedReportDate) || state.dailyReports[0];
  state.selectedReportDate = report.date;
  els['report-date-select'].value = report.date;
  els['report-meta'].textContent = `生成時間：${report.generatedAt || report.date}`;
  els['report-plain-summary'].textContent =
    report.plainSummary || `已核對物品總本，發現 ${report.lowerPriceAlerts?.length || 0} 項更低價貨品。`;

  // 1. 破底價清單
  const alerts = Array.isArray(report.lowerPriceAlerts) ? report.lowerPriceAlerts : [];
  if (alerts.length === 0) {
    els['report-alerts-list'].innerHTML =
      '<div class="empty-state">今日網上優惠未發現低於你「物品總本」實測最低價的貨品 👍</div>';
  } else {
    els['report-alerts-list'].innerHTML = alerts
      .map(
        (a, idx) => `
        <article class="alert-card">
          <div class="alert-card-head">
            <div>
              <h3 class="item-name">${escapeHtml(a.itemName)}</h3>
              <div class="item-meta">${escapeHtml(a.spec || '')} · ${escapeHtml(a.promoCondition || '限時優惠')}${a.validUntil ? ` · 至 ${escapeHtml(a.validUntil)}` : ''}</div>
            </div>
            <span class="savings-pill">慳 ${formatMop(a.savedAmount)}</span>
          </div>
          <div class="alert-compare">
            <div class="compare-box online">
              <div class="compare-label">網上新低（${escapeHtml(a.onlineStore)}）</div>
              <div class="compare-price">${formatMop(a.onlinePrice)}</div>
            </div>
            <div class="compare-box">
              <div class="compare-label">總本原最低（${escapeHtml(a.masterLowestStore || '--')}）</div>
              <div class="compare-price">${formatMop(a.masterLowestPrice)}</div>
            </div>
          </div>
          <div class="alert-footer">
            <span class="alert-note">已自動寫入總本「網上特價提示」（未覆蓋實測價）</span>
            <button type="button" class="btn btn-primary btn-sm btn-promote-deal" data-alert-index="${idx}">
              ✅ 到店核實轉實測價
            </button>
          </div>
        </article>
      `
      )
      .join('');

    els['report-alerts-list'].querySelectorAll('.btn-promote-deal').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const deal = alerts[Number(btn.dataset.alertIndex)];
        if (!deal) return;
        btn.disabled = true;
        btn.textContent = '更新中...';
        try {
          const res = await promoteOnlineDealToVerified(deal.itemId, deal);
          if (Array.isArray(res?.items)) {
            state.items = res.items;
          } else {
            await syncFromBackend(false);
          }
          renderItemsList();
          renderMatchedItemSelect();
          btn.textContent = '已轉為實測最低價 ✓';
          showToast(`已將【${deal.onlineStore} ${formatMop(deal.onlinePrice)}】寫入實測最低價`);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '✅ 到店核實轉實測價';
          showToast(`更新失敗：${err.message}`);
        }
      });
    });
  }

  // 2. 各店優惠摘要
  const summaries = Array.isArray(report.storeSummaries) ? report.storeSummaries : [];
  const storeTabs = ['全部', ...summaries.map((s) => s.store)];
  els['report-store-filters'].innerHTML = storeTabs
    .map(
      (s) =>
        `<button type="button" class="pill ${s === state.selectedReportStore ? 'active' : ''}" data-report-store="${escapeHtml(s)}">${escapeHtml(s)}</button>`
    )
    .join('');

  els['report-store-filters'].querySelectorAll('[data-report-store]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedReportStore = btn.dataset.reportStore;
      renderDailyReport();
    });
  });

  const visibleSummaries =
    state.selectedReportStore === '全部'
      ? summaries
      : summaries.filter((s) => s.store === state.selectedReportStore);

  els['report-summaries-list'].innerHTML = visibleSummaries
    .map(
      (s) => `
      <article class="store-summary-card">
        <h4>
          <span>🏪 ${escapeHtml(s.store)}</span>
          ${s.sourceUrl ? `<a class="source-link" href="${escapeHtml(s.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看來源 ↗</a>` : ''}
        </h4>
        <ul>
          ${(s.highlights || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
        </ul>
      </article>
    `
    )
    .join('');
}

/* ==================== 設定與工具函式 ==================== */

function openSettingsModal() {
  const settings = loadSettings();
  const session = getAuthSession();

  els['settings-gas-url'].value = settings.gasUrl || '';
  els['settings-client-id'].value = settings.googleClientId || '';

  if (settings.demoMode) {
    els['settings-account-box'].innerHTML = `
      <strong>目前模式：Demo 預覽模式</strong><br>
      <span class="helper-text">資料暫存於此手機瀏覽器，設定好 Google Sheets 與 OAuth 後可隨時切換正式模式。</span>
    `;
    els['btn-switch-mode'].textContent = '切換至正式模式（Google 白名單登入）';
    els['btn-logout'].hidden = true;
  } else {
    els['settings-account-box'].innerHTML = `
      <strong>已登入白名單帳號：</strong>${escapeHtml(session?.email || '未登入')}<br>
      <span class="helper-text">上次同步：${state.syncedAt ? new Date(state.syncedAt).toLocaleString('zh-HK') : '剛才'}</span>
    `;
    els['btn-switch-mode'].textContent = '暫時切換至 Demo 預覽模式';
    els['btn-logout'].hidden = false;
  }

  els['settings-modal'].hidden = false;
}

let toastTimer = null;
function showToast(message) {
  els['toast'].textContent = message;
  els['toast'].hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els['toast'].hidden = true;
  }, 2800);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
