/**
 * Google Apps Script (GAS) 通訊層 + 本機離線快取 + Demo 模式狀態管理
 *
 * 重要 CORS 避坑規範：
 * 向 GAS Web App 發送 POST 請求時，必須使用 Content-Type: text/plain;charset=utf-8
 * 以符合瀏覽器 CORS Simple Request 規範，避免觸發 GAS 不支援的 OPTIONS Preflight 預檢請求！
 */

import { STORAGE_KEYS, loadSettings } from './config.js';
import { createInitialDemoState, simulateDemoOcr, simulateDemoReceipt } from './demo-data.js';
import { calculateStandardUnitPrice, roundPrice } from './price-utils.js';

export function getAuthSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session.sessionToken) return null;
    if (session.expiresAt && Date.now() > Number(session.expiresAt)) {
      localStorage.removeItem(STORAGE_KEYS.SESSION);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveAuthSession(session) {
  localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
}

export function clearAuthSession() {
  localStorage.removeItem(STORAGE_KEYS.SESSION);
}

export function getCachedBootstrap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveCachedBootstrap(data) {
  try {
    localStorage.setItem(STORAGE_KEYS.CACHE, JSON.stringify(data));
  } catch {
    // Ignore quota exceeded
  }
}

function getDemoState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DEMO_STATE);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback below
  }
  const initial = createInitialDemoState();
  saveDemoState(initial);
  return initial;
}

function saveDemoState(state) {
  localStorage.setItem(STORAGE_KEYS.DEMO_STATE, JSON.stringify(state));
}

async function callGas(action, payload = {}, { requireAuth = true } = {}) {
  const settings = loadSettings();
  if (!settings.gasUrl) {
    throw new Error('尚未設定 Google Apps Script 網址');
  }

  const session = getAuthSession();
  if (requireAuth && !session?.sessionToken) {
    const err = new Error('請先登入 Google 帳號');
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  const body = {
    action,
    sessionToken: session?.sessionToken || '',
    ...payload,
  };

  const response = await fetch(settings.gasUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`伺服器連線失敗 (HTTP ${response.status})`);
  }

  const result = await response.json();
  if (!result || result.ok !== true) {
    const err = new Error(result?.error || '後端處理失敗');
    err.code = result?.code || 'API_ERROR';
    if (err.code === 'UNAUTHORIZED') {
      clearAuthSession();
    }
    throw err;
  }

  return result.data;
}

export async function loginWithGoogleIdToken(idToken) {
  const data = await callGas('auth_login', { idToken }, { requireAuth: false });
  saveAuthSession(data);
  return data;
}

export async function fetchBootstrap({ forceDemo = false } = {}) {
  const settings = loadSettings();
  if (forceDemo || settings.demoMode) {
    return getDemoState();
  }
  const data = await callGas('bootstrap');
  saveCachedBootstrap(data);
  return data;
}

export async function analyzeShelfLabel({ base64, mimeType, currentStore, itemsSummary }) {
  const settings = loadSettings();
  if (settings.demoMode) {
    await new Promise((r) => setTimeout(r, 700));
    const demoState = getDemoState();
    return simulateDemoOcr(currentStore, demoState.items);
  }

  return callGas('ocr_label', {
    imageBase64: base64,
    mimeType: mimeType || 'image/jpeg',
    currentStore,
    itemsSummary: itemsSummary || [],
  });
}

export async function analyzeReceiptImage({ base64, mimeType, defaultStore, itemsSummary }) {
  const settings = loadSettings();
  if (settings.demoMode) {
    await new Promise((r) => setTimeout(r, 800));
    const demoState = getDemoState();
    return simulateDemoReceipt(defaultStore, demoState.items);
  }

  return callGas('ocr_receipt', {
    imageBase64: base64,
    mimeType: mimeType || 'image/jpeg',
    defaultStore: defaultStore || '其他店舖',
    itemsSummary: itemsSummary || [],
  });
}

export async function submitPriceRecordsBatch(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('沒有勾選任何商品');
  }
  const settings = loadSettings();
  if (settings.demoMode) {
    let lastRes = null;
    for (const rec of records) {
      lastRes = await submitPriceRecord(rec);
    }
    return { savedCount: records.length, items: lastRes?.items || getDemoState().items };
  }

  const data = await callGas('add_prices_batch', { records });
  if (data?.items) {
    const cached = getCachedBootstrap() || {};
    saveCachedBootstrap({ ...cached, items: data.items, syncedAt: new Date().toISOString() });
  }
  return data;
}

export async function submitPriceRecord(record) {
  const settings = loadSettings();
  if (settings.demoMode) {
    const state = getDemoState();
    const today = new Date().toISOString().slice(0, 10);
    const effective = roundPrice(record.effectivePrice);
    const single = roundPrice(record.singlePrice || effective);
    const unitLabel = calculateStandardUnitPrice(effective, record.totalAmount, record.unit);

    let item = record.itemId ? state.items.find((i) => i.itemId === record.itemId) : null;
    if (!item) {
      const nextNum = String(state.items.length + 1).padStart(4, '0');
      item = {
        itemId: `ITEM-${nextNum}`,
        category: record.category || '其他',
        name: record.name,
        spec: record.spec || '',
        totalAmount: Number(record.totalAmount) || '',
        unit: record.unit || '個',
        favorite: false,
        lowestPrice: effective,
        lowestStore: record.store,
        lowestCondition: record.promoCondition || '單件價',
        unitPriceLabel: unitLabel,
        lowestUpdatedAt: today,
        onlinePromoPrice: null,
        onlinePromoInfo: '',
        onlinePromoDate: '',
        storeMatrix: {},
        history: [],
      };
      state.items.unshift(item);
    } else {
      item.name = record.name || item.name;
      item.spec = record.spec || item.spec;
      item.category = record.category || item.category;
      if (record.totalAmount) item.totalAmount = Number(record.totalAmount);
      if (record.unit) item.unit = record.unit;
      if (!item.lowestPrice || effective <= Number(item.lowestPrice)) {
        item.lowestPrice = effective;
        item.lowestStore = record.store;
        item.lowestCondition = record.promoCondition || '單件價';
        item.unitPriceLabel = unitLabel || item.unitPriceLabel;
        item.lowestUpdatedAt = today;
      }
    }

    item.storeMatrix = item.storeMatrix || {};
    item.storeMatrix[record.store] = {
      price: effective,
      singlePrice: single,
      condition: record.promoCondition || '單件價',
      updatedAt: today,
    };
    item.history = item.history || [];
    item.history.unshift({
      date: today,
      store: record.store,
      effectivePrice: effective,
      singlePrice: single,
      condition: record.promoCondition || '單件價',
      source: record.inputMethod || '手動輸入',
      notes: record.notes || '',
    });

    state.syncedAt = new Date().toISOString();
    saveDemoState(state);
    return { item, items: state.items };
  }

  const data = await callGas('add_price', { record });
  if (data?.items) {
    const cached = getCachedBootstrap() || {};
    saveCachedBootstrap({ ...cached, items: data.items, syncedAt: new Date().toISOString() });
  }
  return data;
}

export async function toggleFavoriteItem(itemId, isFavorite) {
  const settings = loadSettings();
  if (settings.demoMode) {
    const state = getDemoState();
    const target = state.items.find((i) => i.itemId === itemId);
    if (target) {
      target.favorite = Boolean(isFavorite);
      saveDemoState(state);
    }
    return { itemId, favorite: Boolean(isFavorite) };
  }
  return callGas('toggle_favorite', { itemId, favorite: Boolean(isFavorite) });
}

export async function promoteOnlineDealToVerified(itemId, dealPayload) {
  const settings = loadSettings();
  if (settings.demoMode) {
    const state = getDemoState();
    const target = itemId ? state.items.find((i) => i.itemId === itemId) : null;
    const effective = dealPayload.onlinePrice || dealPayload.effectivePrice;
    return submitPriceRecord({
      itemId: target ? target.itemId : '',
      name: target ? target.name : dealPayload.itemName || dealPayload.name,
      spec: target ? target.spec : dealPayload.spec || '',
      category: target ? target.category : dealPayload.category || '其他',
      totalAmount: target ? target.totalAmount : '',
      unit: target ? target.unit : '個',
      store: dealPayload.onlineStore || dealPayload.store || '其他店舖',
      singlePrice: dealPayload.originalPrice || effective,
      effectivePrice: effective,
      promoCondition: dealPayload.promoCondition || '日報特價收入',
      inputMethod: target ? '日報核實轉入' : '日報收入總本',
      notes: `從每日優惠日報加入（原有效至 ${dealPayload.validUntil || '當期'}）`,
    });
  }

  return callGas('promote_online_deal', { itemId: itemId || '', deal: dealPayload });
}
