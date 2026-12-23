/**
 * 澳門超市格價王 - 主控制器（極簡三頁 iPhone PWA）
 */

import {
  ALL_STORES,
  ITEM_CATEGORIES,
  MACAU_STORE_GROUPS,
  PROMO_TYPES,
  STORAGE_KEYS,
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
  dailyPromoItems: [],
  syncedAt: '',
  activeTab: 'search',
  searchQuery: '',
  activeCategory: '全部',
  currentStore: getCurrentStore(),
  activePromoType: 'single',
  reportView: 'deals',
  reportSearchQuery: '',
  reportSort: 'audit',
  selectedReportStore: '全部',
  selectedReportCategory: '全部',
  shoppingList: loadShoppingList(),
  lightbox: {
    primarySrc: '',
    altSrc: '',
    showingAlt: false,
    zoomed: false,
  },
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
    'report-plain-summary',
    'store-wide-details',
    'store-wide-count',
    'store-wide-list',
    'shopping-list-details',
    'shopping-list-count',
    'shopping-list-body',
    'btn-clear-shopping-list',
    'btn-view-deals',
    'btn-view-posters',
    'report-deals-view',
    'report-posters-view',
    'report-search-input',
    'btn-clear-report-search',
    'report-sort-select',
    'report-store-filters',
    'report-category-filters',
    'report-deals-summary',
    'report-deals-list',
    'report-posters-grid',
    'nav-alert-dot',
    'media-lightbox',
    'lightbox-title',
    'lightbox-subtitle',
    'btn-lightbox-toggle-src',
    'btn-lightbox-zoom',
    'btn-close-lightbox',
    'lightbox-stage',
    'lightbox-img',
    'lightbox-poster-items',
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

  // 日報雙視圖切換、搜尋、排序與買餸清單
  document.querySelectorAll('[data-report-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportView = btn.dataset.reportView;
      els['btn-view-deals'].classList.toggle('active', state.reportView === 'deals');
      els['btn-view-posters'].classList.toggle('active', state.reportView === 'posters');
      els['report-deals-view'].hidden = state.reportView !== 'deals';
      els['report-posters-view'].hidden = state.reportView !== 'posters';
    });
  });

  els['report-search-input'].addEventListener('input', (e) => {
    state.reportSearchQuery = e.target.value;
    els['btn-clear-report-search'].hidden = !state.reportSearchQuery;
    renderDailyDealsList();
  });

  els['btn-clear-report-search'].addEventListener('click', () => {
    state.reportSearchQuery = '';
    els['report-search-input'].value = '';
    els['btn-clear-report-search'].hidden = true;
    renderDailyDealsList();
    els['report-search-input'].focus();
  });

  els['report-sort-select'].addEventListener('change', (e) => {
    state.reportSort = e.target.value;
    renderDailyDealsList();
  });

  els['btn-clear-shopping-list'].addEventListener('click', () => {
    state.shoppingList = [];
    saveShoppingList(state.shoppingList);
    renderShoppingList();
    renderDailyDealsList();
    showToast('已清空今日買餸清單');
  });

  // 全螢幕高清圖片燈箱控制
  els['btn-close-lightbox'].addEventListener('click', closeLightbox);
  els['btn-lightbox-zoom'].addEventListener('click', () => {
    state.lightbox.zoomed = !state.lightbox.zoomed;
    els['lightbox-stage'].classList.toggle('zoomed', state.lightbox.zoomed);
    els['btn-lightbox-zoom'].textContent = state.lightbox.zoomed ? '🔍 還原 1x' : '🔍 放大 2x';
  });
  els['btn-lightbox-toggle-src'].addEventListener('click', () => {
    if (!state.lightbox.altSrc) return;
    state.lightbox.showingAlt = !state.lightbox.showingAlt;
    els['lightbox-img'].src = state.lightbox.showingAlt
      ? state.lightbox.altSrc
      : state.lightbox.primarySrc;
    els['btn-lightbox-toggle-src'].textContent = state.lightbox.showingAlt ? '回看單品圖' : '切換原版 DM';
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
  state.dailyPromoItems = Array.isArray(data?.dailyPromoItems) ? data.dailyPromoItems : [];
  state.syncedAt = data?.syncedAt || '';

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

/* ==================== 分頁 3：每日視覺圖鑑與海報畫廊（零外部連結） ==================== */

function loadShoppingList() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SHOPPING_LIST);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveShoppingList(list) {
  try {
    localStorage.setItem(STORAGE_KEYS.SHOPPING_LIST, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function updateNavAlertBadge() {
  const lowerCount = state.dailyPromoItems.filter((d) => d.isLowerThanMaster).length;
  const fallbackCount = state.dailyReports[0]?.lowerPriceAlerts?.length || 0;
  const count = lowerCount || fallbackCount;
  els['nav-alert-dot'].hidden = count <= 0;
  els['nav-alert-dot'].textContent = String(count);
}

function renderDailyReport() {
  const latest = state.dailyReports[0] || null;
  const posters = Array.isArray(latest?.posters) ? latest.posters : [];
  const storeWideOffers = Array.isArray(latest?.storeWideOffers) ? latest.storeWideOffers : [];

  if (!latest && state.dailyPromoItems.length === 0) {
    els['report-meta'].textContent = '每日早上 08:00 自動抓取澳門各大超市與藥房精確特價';
    els['report-plain-summary'].textContent =
      '尚未收到最新特價數據。每日早上 08:00 會自動更新並存入「每日特價明細」。';
  } else {
    els['report-meta'].textContent = `最新更新：${latest?.generatedAt || latest?.date || '今日'} · 零外部跳轉純圖文數據`;
    els['report-plain-summary'].textContent =
      latest?.plainSummary ||
      `共收錄 ${state.dailyPromoItems.length} 件精確標價特價品與 ${posters.length} 張原版 DM 海報。`;
  }

  // 1. 頂部可摺疊：💳 支付與全店滿減小貼士
  if (storeWideOffers.length > 0) {
    els['store-wide-details'].hidden = false;
    els['store-wide-count'].textContent = String(storeWideOffers.length);
    els['store-wide-list'].innerHTML = storeWideOffers
      .map(
        (off) =>
          `<li><strong>【${escapeHtml(off.store)}】</strong>${escapeHtml(off.title)}${off.validUntil ? `（至 ${escapeHtml(off.validUntil)}）` : ''}</li>`
      )
      .join('');
  } else {
    els['store-wide-details'].hidden = true;
  }

  // 2. 頂部可摺疊：🛒 今日買餸清單
  renderShoppingList();

  // 3. 渲染「精確特價商品卡」與「DM 原版海報畫廊」
  renderDailyDealsFilters();
  renderDailyDealsList();
  renderPostersGallery(posters);
}

function renderShoppingList() {
  const list = state.shoppingList;
  if (!list.length) {
    els['shopping-list-details'].hidden = true;
    return;
  }
  els['shopping-list-details'].hidden = false;
  const remaining = list.filter((x) => !x.checked).length;
  els['shopping-list-count'].textContent = `${remaining}/${list.length}`;

  els['shopping-list-body'].innerHTML = list
    .map(
      (entry, idx) => `
      <div class="shopping-item-row ${entry.checked ? 'checked' : ''}">
        <label class="shopping-item-left">
          <input type="checkbox" data-shop-toggle="${idx}" ${entry.checked ? 'checked' : ''}>
          <span><strong>【${escapeHtml(entry.store)}】</strong>${escapeHtml(entry.name)} <strong>${formatMop(entry.price)}</strong></span>
        </label>
        <button type="button" class="clear-btn" data-shop-remove="${idx}" aria-label="移除">✕</button>
      </div>
    `
    )
    .join('');

  els['shopping-list-body'].querySelectorAll('[data-shop-toggle]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const i = Number(chk.dataset.shopToggle);
      if (state.shoppingList[i]) {
        state.shoppingList[i].checked = chk.checked;
        saveShoppingList(state.shoppingList);
        renderShoppingList();
      }
    });
  });

  els['shopping-list-body'].querySelectorAll('[data-shop-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.shopRemove);
      state.shoppingList.splice(i, 1);
      saveShoppingList(state.shoppingList);
      renderShoppingList();
      renderDailyDealsList();
    });
  });
}

function renderDailyDealsFilters() {
  const stores = Array.from(new Set(state.dailyPromoItems.map((d) => d.store).filter(Boolean)));
  const storeTabs = ['全部', '🔥 破底價', ...stores];
  if (!storeTabs.includes(state.selectedReportStore)) {
    state.selectedReportStore = '全部';
  }

  els['report-store-filters'].innerHTML = storeTabs
    .map(
      (s) =>
        `<button type="button" class="pill ${s === state.selectedReportStore ? 'active' : ''}" data-report-store="${escapeHtml(s)}">${escapeHtml(s)}</button>`
    )
    .join('');

  els['report-store-filters'].querySelectorAll('[data-report-store]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedReportStore = btn.dataset.reportStore;
      renderDailyDealsFilters();
      renderDailyDealsList();
    });
  });

  const cats = Array.from(new Set(state.dailyPromoItems.map((d) => d.category).filter(Boolean)));
  const catTabs = ['全部', ...cats];
  if (!catTabs.includes(state.selectedReportCategory)) {
    state.selectedReportCategory = '全部';
  }

  els['report-category-filters'].innerHTML =
    cats.length > 1
      ? catTabs
          .map(
            (c) =>
              `<button type="button" class="pill ${c === state.selectedReportCategory ? 'active' : ''}" data-report-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
          )
          .join('')
      : '';

  els['report-category-filters'].querySelectorAll('[data-report-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedReportCategory = btn.dataset.reportCat;
      renderDailyDealsFilters();
      renderDailyDealsList();
    });
  });
}

function renderDailyDealsList() {
  const q = normalizeText(state.reportSearchQuery);
  let filtered = state.dailyPromoItems.filter((d) => {
    if (state.selectedReportStore === '🔥 破底價' && !d.isLowerThanMaster) return false;
    if (
      state.selectedReportStore !== '全部' &&
      state.selectedReportStore !== '🔥 破底價' &&
      d.store !== state.selectedReportStore
    ) {
      return false;
    }
    if (state.selectedReportCategory !== '全部' && d.category !== state.selectedReportCategory) {
      return false;
    }
    if (!q) return true;
    return normalizeText(`${d.name} ${d.spec} ${d.store} ${d.category} ${d.promoCondition}`).includes(q);
  });

  if (state.reportSort === 'price_asc') {
    filtered.sort((a, b) => Number(a.effectivePrice) - Number(b.effectivePrice));
  } else if (state.reportSort === 'store') {
    filtered.sort(
      (a, b) =>
        String(a.store).localeCompare(String(b.store), 'zh-Hant') ||
        Number(a.effectivePrice) - Number(b.effectivePrice)
    );
  } else {
    filtered.sort(
      (a, b) =>
        (b.isLowerThanMaster ? 1 : 0) - (a.isLowerThanMaster ? 1 : 0) ||
        Number(b.savedAmount || 0) - Number(a.savedAmount || 0) ||
        Number(a.effectivePrice) - Number(b.effectivePrice)
    );
  }

  els['report-deals-summary'].innerHTML = `
    <span>顯示 ${filtered.length} / ${state.dailyPromoItems.length} 件精確特價品</span>
    <span>點商品縮圖可放大核對原版 DM</span>
  `;

  if (filtered.length === 0) {
    els['report-deals-list'].innerHTML = `
      <div class="empty-state">
        <p>${state.dailyPromoItems.length === 0 ? '今日尚未拆出具體標價貨品，可切換「🖼️ DM 原版海報畫廊」查看原圖。' : '找不到符合篩選條件的特價貨品。'}</p>
      </div>
    `;
    return;
  }

  els['report-deals-list'].innerHTML = filtered.map((d) => renderDealCardHtml(d)).join('');

  // 綁定縮圖放大燈箱
  els['report-deals-list'].querySelectorAll('[data-open-deal-img]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const deal = state.dailyPromoItems.find((x) => x.dealId === btn.dataset.openDealImg);
      if (!deal) return;
      const forcePoster = btn.dataset.forcePoster === 'true';
      const primary = forcePoster ? deal.posterImageUrl || deal.imageUrl : deal.imageUrl || deal.posterImageUrl;
      const alt = forcePoster ? (deal.imageUrl !== primary ? deal.imageUrl : '') : deal.posterImageUrl !== primary ? deal.posterImageUrl : '';
      if (!primary) {
        showToast('此商品暫無附圖');
        return;
      }
      openLightbox({
        title: `${deal.name} ${formatMop(deal.effectivePrice)}`,
        subtitle: `${deal.store} · ${deal.spec || ''} · ${deal.promoCondition || '特價'}`,
        primarySrc: primary,
        altSrc: alt,
        posterId: forcePoster ? deal.posterId : '',
      });
    });
  });

  // 綁定「🛒 加入買餸清單」
  els['report-deals-list'].querySelectorAll('[data-toggle-cart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const deal = state.dailyPromoItems.find((x) => x.dealId === btn.dataset.toggleCart);
      if (!deal) return;
      const existingIdx = state.shoppingList.findIndex((x) => x.dealId === deal.dealId);
      if (existingIdx >= 0) {
        state.shoppingList.splice(existingIdx, 1);
        showToast(`已從買餸清單移除：${deal.name}`);
      } else {
        state.shoppingList.push({
          dealId: deal.dealId,
          store: deal.store,
          name: deal.name,
          price: deal.effectivePrice,
          checked: false,
        });
        showToast(`已加入今日買餸清單 🛒`);
      }
      saveShoppingList(state.shoppingList);
      renderShoppingList();
      renderDailyDealsList();
    });
  });

  // 綁定「➕ 收入物品總本／✅ 核實轉實測價」
  els['report-deals-list'].querySelectorAll('[data-promote-deal]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deal = state.dailyPromoItems.find((x) => x.dealId === btn.dataset.promoteDeal);
      if (!deal) return;
      btn.disabled = true;
      btn.textContent = '寫入中...';
      try {
        const res = await promoteOnlineDealToVerified(deal.matchedItemId || '', {
          itemName: deal.name,
          spec: deal.spec,
          category: deal.category,
          onlineStore: deal.store,
          onlinePrice: deal.effectivePrice,
          originalPrice: deal.originalPrice,
          promoCondition: deal.promoCondition,
          validUntil: deal.validUntil,
        });
        if (Array.isArray(res?.items)) {
          state.items = res.items;
        } else {
          await syncFromBackend(false);
        }
        renderItemsList();
        renderMatchedItemSelect();
        btn.textContent = '已寫入總本 ✓';
        showToast(`✅ 已將【${deal.store}】${deal.name} ${formatMop(deal.effectivePrice)} 寫入總本`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = deal.matchedItemId ? '✅ 核實轉實測價' : '➕ 收入物品總本';
        showToast(`寫入失敗：${err.message}`);
      }
    });
  });
}

function renderDealCardHtml(d) {
  const inCart = state.shoppingList.some((x) => x.dealId === d.dealId);
  const thumbHtml = d.imageUrl
    ? `<img class="deal-thumb-img" src="${escapeHtml(d.imageUrl)}" alt="${escapeHtml(d.name)}" loading="lazy">
       <span class="deal-zoom-hint">🔍</span>`
    : `<div class="deal-thumb-placeholder"><span>🏷️</span><span>${escapeHtml(d.store)}</span></div>`;

  const auditLine =
    d.isLowerThanMaster && d.savedAmount > 0
      ? `<div class="deal-audit-line">🔥 比總本【${escapeHtml(d.masterLowestStore || '原最低')} ${formatMop(d.masterLowestPrice)}】再慳 ${formatMop(d.savedAmount)}！</div>`
      : d.matchedItemId && d.masterLowestPrice
        ? `<div class="matrix-meta">總本實測最低：${formatMop(d.masterLowestPrice)}（${escapeHtml(d.masterLowestStore || '--')}）</div>`
        : '';

  return `
    <article class="deal-card ${d.isLowerThanMaster ? 'lower-alert' : ''}">
      <div class="deal-card-main">
        <button type="button" class="deal-thumb-btn" data-open-deal-img="${escapeHtml(d.dealId)}" aria-label="放大檢視商品圖">
          ${thumbHtml}
        </button>
        <div class="deal-info">
          <div class="deal-badges">
            <span class="store-badge">${escapeHtml(d.store)}</span>
            <span class="tag-chip">${escapeHtml(d.category || '其他')}</span>
            ${d.isLowerThanMaster ? '<span class="savings-pill" style="padding:2px 7px;font-size:11px;">破底價</span>' : ''}
          </div>
          <h3 class="item-name">${escapeHtml(d.name)}</h3>
          <div class="item-meta">
            ${d.spec ? `<span>${escapeHtml(d.spec)}</span>` : ''}
            <span>${escapeHtml(d.promoCondition || '特價')}</span>
            ${d.validUntil ? `<span>· 至 ${escapeHtml(d.validUntil)}</span>` : ''}
          </div>
          <div class="deal-price-line">
            <span class="deal-price">${formatMop(d.effectivePrice)}</span>
            ${d.originalPrice ? `<span class="deal-orig-price">原價 ${formatMop(d.originalPrice)}</span>` : ''}
          </div>
          ${auditLine}
        </div>
      </div>
      <div class="deal-card-actions">
        <button type="button" class="btn btn-outline deal-action-btn ${inCart ? 'in-cart' : ''}" data-toggle-cart="${escapeHtml(d.dealId)}">
          ${inCart ? '✓ 在買餸清單' : '🛒 加入買餸'}
        </button>
        <button type="button" class="btn btn-primary deal-action-btn" data-promote-deal="${escapeHtml(d.dealId)}">
          ${d.matchedItemId ? '✅ 核實轉實測價' : '➕ 收入總本'}
        </button>
        ${
          d.posterImageUrl
            ? `<button type="button" class="btn btn-secondary btn-sm" data-open-deal-img="${escapeHtml(d.dealId)}" data-force-poster="true">🖼️ 原版DM</button>`
            : ''
        }
      </div>
    </article>
  `;
}

function renderPostersGallery(posters) {
  if (!posters.length) {
    els['report-posters-grid'].innerHTML =
      '<div class="empty-state" style="grid-column:1/-1;">本期暫未抓到超市 DM 宣傳單張圖片。</div>';
    return;
  }

  els['report-posters-grid'].innerHTML = posters
    .map(
      (p) => `
      <article class="poster-card" data-poster-id="${escapeHtml(p.posterId)}">
        <div class="poster-card-img-wrap">
          <img class="poster-card-img" src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.title)}" loading="lazy">
        </div>
        <div class="poster-card-meta">
          <div class="deal-badges">
            <span class="store-badge">${escapeHtml(p.store)}</span>
            <span class="tag-chip">已拆出 ${p.itemCount || 0} 件</span>
          </div>
          <div class="poster-card-title">${escapeHtml(p.title)}</div>
        </div>
      </article>
    `
    )
    .join('');

  els['report-posters-grid'].querySelectorAll('[data-poster-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const p = posters.find((x) => x.posterId === card.dataset.posterId);
      if (!p) return;
      openLightbox({
        title: `${p.store} · ${p.title}`,
        subtitle: `已從此海報拆出 ${p.itemCount || 0} 件精確特價品（點擊上方可放大 2x 拖曳細看）`,
        primarySrc: p.imageUrl,
        altSrc: '',
        posterId: p.posterId,
      });
    });
  });
}

function openLightbox({ title, subtitle, primarySrc, altSrc, posterId }) {
  state.lightbox = {
    primarySrc,
    altSrc: altSrc || '',
    showingAlt: false,
    zoomed: false,
  };
  els['lightbox-title'].textContent = title || '圖片檢視';
  els['lightbox-subtitle'].textContent = subtitle || '';
  els['lightbox-img'].src = primarySrc;
  els['lightbox-stage'].classList.remove('zoomed');
  els['btn-lightbox-zoom'].textContent = '🔍 放大 2x';

  if (altSrc) {
    els['btn-lightbox-toggle-src'].hidden = false;
    els['btn-lightbox-toggle-src'].textContent = '切換原版 DM';
  } else {
    els['btn-lightbox-toggle-src'].hidden = true;
  }

  // 若檢視的是 DM 原版海報，底部列出從該張海報拆出的精確商品價錢清單
  const linkedItems = posterId
    ? state.dailyPromoItems.filter((d) => d.posterId === posterId)
    : [];
  if (linkedItems.length > 0) {
    els['lightbox-poster-items'].hidden = false;
    els['lightbox-poster-items'].innerHTML = `
      <div class="field-label">📋 此海報拆出的精確特價清單（${linkedItems.length} 件）</div>
      ${linkedItems
        .map(
          (d) => `
          <div class="lightbox-poster-row">
            <span>${escapeHtml(d.name)} ${d.spec ? `<small>(${escapeHtml(d.spec)})</small>` : ''}</span>
            <strong>${formatMop(d.effectivePrice)}</strong>
          </div>
        `
        )
        .join('')}
    `;
  } else {
    els['lightbox-poster-items'].hidden = true;
  }

  els['media-lightbox'].hidden = false;
}

function closeLightbox() {
  els['media-lightbox'].hidden = true;
  els['lightbox-img'].src = '';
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
