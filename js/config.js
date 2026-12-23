/**
 * 澳門超市格價王 - 全域設定與澳門零售點清單
 * 可選擇直接在此預填你的部署網址與 Google OAuth Client ID，或在網頁首次開啟時透過介面輸入（儲存在 iPhone 本機）。
 */

export const DEFAULT_CONFIG = {
  // 已預填正式部署網址與 Google OAuth Client ID（皆為前端公開識別碼，後端受 Gmail 白名單保護）
  gasUrl: 'https://script.google.com/macros/s/AKfycbz8UAvDtMnR--_Y3zdQaexha_hIZ4r-jfbAaBSJKXj-lkfgtD5X5JFYZu6vagihiWzHcg/exec',
  googleClientId: '614030384819-l48u0qho7qn6i65jdmi9mr0o7lnsvi1p.apps.googleusercontent.com',
};

export const STORAGE_KEYS = {
  SETTINGS: 'pbm_settings_v1',
  SESSION: 'pbm_session_v1',
  CACHE: 'pbm_bootstrap_cache_v1',
  CURRENT_STORE: 'pbm_current_store_v1',
  DEMO_STATE: 'pbm_demo_state_v1',
  SHOPPING_LIST: 'pbm_shopping_list_v1',
};

export const MACAU_STORE_GROUPS = [
  {
    id: 'mainstream',
    label: '主流超市',
    stores: ['來來', '新苗', '百佳/TASTE'],
  },
  {
    id: 'local_chain',
    label: '本地連鎖',
    stores: ['泰豐', '宏基', '大昌食品', '成昌'],
  },
  {
    id: 'pharmacy',
    label: '藥房護理',
    stores: ['非凡藥房', '便民藥房', '萬寧', '屈臣氏'],
  },
  {
    id: 'other',
    label: '其他',
    stores: ['其他店舖'],
  },
];

export const ALL_STORES = MACAU_STORE_GROUPS.flatMap((group) => group.stores);

export const ITEM_CATEGORIES = [
  '飲品乳製',
  '糧油麵食',
  '零食餅乾',
  '凍肉急凍',
  '藥房護理',
  '家居清潔',
  '其他',
];

export const PROMO_TYPES = [
  { id: 'single', label: '單件價' },
  { id: 'multi_total', label: '多件共$' },
  { id: 'buy_get_free', label: '買N送M' },
  { id: 'second_half', label: '第2件半價' },
  { id: 'member', label: '會員價' },
];

export const UNIT_OPTIONS = [
  { value: 'ml', label: 'ml (毫升)' },
  { value: 'g', label: 'g (克)' },
  { value: '個', label: '個 / 包 / 卷' },
];

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      gasUrl: (parsed.gasUrl || DEFAULT_CONFIG.gasUrl || '').trim(),
      googleClientId: (parsed.googleClientId || DEFAULT_CONFIG.googleClientId || '').trim(),
      demoMode: Boolean(parsed.demoMode),
    };
  } catch {
    return {
      gasUrl: DEFAULT_CONFIG.gasUrl,
      googleClientId: DEFAULT_CONFIG.googleClientId,
      demoMode: false,
    };
  }
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(next));
  return next;
}

export function getCurrentStore() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.CURRENT_STORE);
    return saved || '來來';
  } catch {
    return '來來';
  }
}

export function setCurrentStore(storeName) {
  if (!storeName) return;
  try {
    localStorage.setItem(STORAGE_KEYS.CURRENT_STORE, storeName);
  } catch {
    // Ignore storage quota errors in private browsing
  }
}
