/**
 * 澳門超市格價王（Price Battle Macau）Google Apps Script 後端
 *
 * 使用方式：
 * 1. 開啟你的 Google Sheets -> 擴充功能 -> Apps Script -> 將本檔案內容完整貼入 Code.gs。
 * 2. 點選上方函式選單執行一次 `setupWorkbook()`，系統會自動建立四張格式化工作表：
 *    - 物品總本
 *    - 各超市橫向比價表
 *    - 價格歷史流水帳
 *    - 優惠日報
 * 3. 在左側「專案設定 -> 指令碼屬性（Script Properties）」新增以下 4 個必要設定：
 *    - GOOGLE_CLIENT_ID   : 你的 Google Cloud OAuth 2.0 Client ID
 *    - ALLOWED_EMAILS     : 允許登入的 Gmail 白名單（多人可用逗號分隔，例：me@gmail.com,family@gmail.com）
 *    - GEMINI_API_KEY     : Google AI Studio 免費 Gemini API Key
 *    - AUTOMATION_SECRET  : 自訂高強度隨機密碼（供 GitHub Actions 每日自動更新優惠日報使用）
 * 4. 按右上角「部署 -> 新增部署作業 -> 網頁應用程式」，執行身分選「我」，誰可以存取選「所有人」，
 *    複製產生的 Web App URL 貼入 PWA 與 GitHub Secrets。
 */

const SHEET_NAMES = {
  MASTER: '物品總本',
  MATRIX: '各超市橫向比價表',
  HISTORY: '價格歷史流水帳',
  REPORTS: '優惠日報',
  DAILY_DEALS: '每日特價明細',
};

const TRACKED_STORES = [
  '來來',
  '新苗',
  '百佳/TASTE',
  '泰豐',
  '宏基',
  '大昌食品',
  '成昌',
  '非凡藥房',
  '便民藥房',
  '萬寧',
  '屈臣氏',
  '其他店舖',
];

const MASTER_HEADERS = [
  '物品ID',
  '分類',
  '物品名稱',
  '規格容量',
  '標準總量數值',
  '標準單位',
  '常買收藏',
  '實測最低價(MOP)',
  '最低價店舖',
  '最低價條件',
  '每標準單位價',
  '最低價更新日期',
  '最新網上特價提示(MOP)',
  '網上特價店舖及說明',
  '網上特價核對日期',
];

const MATRIX_HEADERS = ['物品ID', '物品名稱', '規格容量', '全場最低價', '最抵店舖'].concat(TRACKED_STORES);

const HISTORY_HEADERS = [
  '紀錄ID',
  '時間戳記',
  '物品ID',
  '物品名稱',
  '規格容量',
  '零售點',
  '折算入手單價(MOP)',
  '單買原價(MOP)',
  '優惠條件',
  '每標準單位價',
  '輸入方式',
  '紀錄人Email',
  '備註',
];

const REPORT_HEADERS = [
  '日報日期',
  '生成時間',
  '破底價數量',
  '破底價核對JSON',
  '海報與全店優惠JSON',
  '純文字摘要',
];

const DAILY_DEALS_HEADERS = [
  '特價ID',
  '更新日期',
  '零售點',
  '分類',
  '貨品名稱',
  '規格容量',
  '折算單件價(MOP)',
  '原價/標價(MOP)',
  '優惠條件',
  '優惠期',
  '縮圖網址',
  '原版海報網址',
  '所屬海報ID',
  '配對總本ID',
  '總本核對狀態',
  '比總本慳(MOP)',
];

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days for smooth iPhone Home Screen PWA login

/**
 * 首次部署請手動執行此函式，一鍵自動初始化四張工作表與格式
 */
function setupWorkbook() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const master = ensureSheet_(ss, SHEET_NAMES.MASTER, MASTER_HEADERS, '#059669');
  master.getRange('H2:H').setNumberFormat('#,##0.00');
  master.getRange('M2:M').setNumberFormat('#,##0.00');

  const matrix = ensureSheet_(ss, SHEET_NAMES.MATRIX, MATRIX_HEADERS, '#047857');
  matrix.getRange(2, 4, Math.max(1, matrix.getMaxRows() - 1), 1).setNumberFormat('#,##0.00');
  matrix.getRange(2, 6, Math.max(1, matrix.getMaxRows() - 1), TRACKED_STORES.length).setNumberFormat('#,##0.00');

  // 為各超市橫向比價表套用條件格式：自動綠底標示每列最平超市
  const storeRange = matrix.getRange(2, 6, Math.max(50, matrix.getMaxRows() - 1), TRACKED_STORES.length);
  const lastColLetter = columnToLetter_(5 + TRACKED_STORES.length);
  const minRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(`=AND(ISNUMBER(F2), F2=MIN($F2:$${lastColLetter}2))`)
    .setBackground('#D1FAE5')
    .setFontColor('#065F46')
    .setBold(true)
    .setRanges([storeRange])
    .build();
  matrix.setConditionalFormatRules([minRule]);

  const history = ensureSheet_(ss, SHEET_NAMES.HISTORY, HISTORY_HEADERS, '#0F766E');
  history.getRange('G2:H').setNumberFormat('#,##0.00');

  ensureSheet_(ss, SHEET_NAMES.REPORTS, REPORT_HEADERS, '#B45309');

  const dailyDeals = ensureSheet_(ss, SHEET_NAMES.DAILY_DEALS, DAILY_DEALS_HEADERS, '#D97706');
  dailyDeals.getRange('G2:H').setNumberFormat('#,##0.00');
  dailyDeals.getRange('P2:P').setNumberFormat('#,##0.00');

  return { ok: true, message: '已完成五張澳門格價工作表初始化！' };
}

function ensureSheet_(ss, name, headers, headerColor) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  const existingHeader = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const isEmpty = existingHeader.every((cell) => !cell);
  if (isEmpty) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  const headerRange = sheet.getRange(1, 1, 1, headers.length);
  headerRange.setBackground(headerColor).setFontColor('#FFFFFF').setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

function columnToLetter_(col) {
  let letter = '';
  let temp = col;
  while (temp > 0) {
    const rem = (temp - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    temp = Math.floor((temp - rem - 1) / 26);
  }
  return letter;
}

function doGet() {
  return jsonOutput_({
    ok: true,
    service: 'Price Battle Macau API',
    timeZone: 'Asia/Macau',
    now: Utilities.formatDate(new Date(), 'Asia/Macau', 'yyyy-MM-dd HH:mm:ss'),
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOutput_({ ok: false, code: 'BAD_REQUEST', error: '缺少請求內容' });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || '').trim();

    if (action === 'auth_login') {
      return jsonOutput_({ ok: true, data: handleAuthLogin_(payload) });
    }

    // GitHub Actions 自動化專用端點（以獨立 AUTOMATION_SECRET 驗證）
    if (action === 'automation_get_items' || action === 'automation_publish_report') {
      verifyAutomationSecret_(payload.automationSecret);
      if (action === 'automation_get_items') {
        return jsonOutput_({ ok: true, data: handleAutomationGetItems_() });
      }
      return withLock_(() => jsonOutput_({ ok: true, data: handleAutomationPublishReport_(payload) }));
    }

    // 一般使用者端點：必須通過 Google OAuth 白名單簽發之 30 天 Session Token 驗證
    const user = verifySession_(payload.sessionToken);

    if (action === 'bootstrap') {
      return jsonOutput_({ ok: true, data: handleBootstrap_() });
    }
    if (action === 'ocr_label') {
      return jsonOutput_({ ok: true, data: handleOcrLabel_(payload) });
    }
    if (action === 'ocr_receipt') {
      return jsonOutput_({ ok: true, data: handleOcrReceipt_(payload) });
    }
    if (action === 'add_price') {
      return withLock_(() => jsonOutput_({ ok: true, data: handleAddPrice_(payload.record, user.email) }));
    }
    if (action === 'add_prices_batch') {
      return withLock_(() => jsonOutput_({ ok: true, data: handleAddPricesBatch_(payload.records, user.email) }));
    }
    if (action === 'toggle_favorite') {
      return withLock_(() => jsonOutput_({ ok: true, data: handleToggleFavorite_(payload) }));
    }
    if (action === 'promote_online_deal') {
      return withLock_(() => jsonOutput_({ ok: true, data: handlePromoteOnlineDeal_(payload, user.email) }));
    }

    return jsonOutput_({ ok: false, code: 'UNKNOWN_ACTION', error: `不支援的操作：${action}` });
  } catch (err) {
    const code = err.code || 'INTERNAL_ERROR';
    return jsonOutput_({ ok: false, code: code, error: err.message || String(err) });
  }
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function makeError_(message, code) {
  const err = new Error(message);
  err.code = code || 'API_ERROR';
  return err;
}

/* ==================== 認證與安全白名單層 ==================== */

function getScriptProp_(key, required) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (required && (!value || !String(value).trim())) {
    throw makeError_(`後端尚未設定 Script Property：${key}`, 'SERVER_CONFIG_MISSING');
  }
  return value ? String(value).trim() : '';
}

function handleAuthLogin_(payload) {
  const idToken = String(payload.idToken || '').trim();
  if (!idToken) {
    throw makeError_('缺少 Google 登入憑證 (idToken)', 'UNAUTHORIZED');
  }

  const clientId = getScriptProp_('GOOGLE_CLIENT_ID', true);
  const allowedRaw = getScriptProp_('ALLOWED_EMAILS', true);
  const allowedSet = allowedRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const resp = UrlFetchApp.fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
    { muteHttpExceptions: true }
  );
  if (resp.getResponseCode() !== 200) {
    throw makeError_('Google 身分憑證驗證失敗或已過期，請重新登入', 'UNAUTHORIZED');
  }

  const info = JSON.parse(resp.getContentText());
  if (info.aud !== clientId) {
    throw makeError_('OAuth Client ID 不吻合，拒絕存取', 'UNAUTHORIZED');
  }
  if (String(info.email_verified) !== 'true') {
    throw makeError_('此 Google 帳號尚未驗證 Email', 'UNAUTHORIZED');
  }

  const email = String(info.email || '').toLowerCase();
  if (allowedSet.indexOf(email) === -1) {
    throw makeError_(`帳號 ${email} 不在授權白名單內`, 'FORBIDDEN');
  }

  return createSession_(email, info.name || email, info.picture || '');
}

function createSession_(email, name, picture) {
  const props = PropertiesService.getScriptProperties();
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const sessionToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');

  const raw = props.getProperty('SESSIONS_JSON');
  let sessions = {};
  try {
    sessions = raw ? JSON.parse(raw) : {};
  } catch (e) {
    sessions = {};
  }

  // 清除已過期 session，控制大小
  const cleaned = {};
  Object.keys(sessions).forEach((tok) => {
    if (sessions[tok] && sessions[tok].expiresAt > now) {
      cleaned[tok] = sessions[tok];
    }
  });

  const keys = Object.keys(cleaned);
  if (keys.length >= 25) {
    keys.sort((a, b) => cleaned[a].expiresAt - cleaned[b].expiresAt);
    delete cleaned[keys[0]];
  }

  cleaned[sessionToken] = { email, name, picture, expiresAt };
  props.setProperty('SESSIONS_JSON', JSON.stringify(cleaned));

  return { email, name, picture, sessionToken, expiresAt };
}

function verifySession_(sessionToken) {
  if (!sessionToken) {
    throw makeError_('尚未登入，請先透過 Google 白名單帳號登入', 'UNAUTHORIZED');
  }
  const raw = PropertiesService.getScriptProperties().getProperty('SESSIONS_JSON');
  if (!raw) {
    throw makeError_('登入狀態已失效，請重新登入', 'UNAUTHORIZED');
  }
  let sessions = {};
  try {
    sessions = JSON.parse(raw);
  } catch (e) {
    throw makeError_('登入狀態已失效，請重新登入', 'UNAUTHORIZED');
  }

  const entry = sessions[sessionToken];
  if (!entry || Date.now() > Number(entry.expiresAt)) {
    throw makeError_('登入已過期，請重新登入 Google', 'UNAUTHORIZED');
  }

  // 再次檢查是否仍在白名單內（支援即時撤銷權限）
  const allowedRaw = getScriptProp_('ALLOWED_EMAILS', true);
  const allowedSet = allowedRaw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (allowedSet.indexOf(String(entry.email).toLowerCase()) === -1) {
    throw makeError_('此帳號已從白名單移除', 'UNAUTHORIZED');
  }

  return entry;
}

function verifyAutomationSecret_(provided) {
  const expected = getScriptProp_('AUTOMATION_SECRET', true);
  const a = String(provided || '');
  if (!a || a.length !== expected.length) {
    throw makeError_('自動化密鑰驗證失敗', 'UNAUTHORIZED');
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= a.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) {
    throw makeError_('自動化密鑰驗證失敗', 'UNAUTHORIZED');
  }
}

/* ==================== 資料讀取與業務邏輯 ==================== */

function getSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (
    !ss.getSheetByName(SHEET_NAMES.MASTER) ||
    !ss.getSheetByName(SHEET_NAMES.MATRIX) ||
    !ss.getSheetByName(SHEET_NAMES.DAILY_DEALS)
  ) {
    setupWorkbook();
  }
  return {
    master: ss.getSheetByName(SHEET_NAMES.MASTER),
    matrix: ss.getSheetByName(SHEET_NAMES.MATRIX),
    history: ss.getSheetByName(SHEET_NAMES.HISTORY),
    reports: ss.getSheetByName(SHEET_NAMES.REPORTS),
    dailyDeals: ss.getSheetByName(SHEET_NAMES.DAILY_DEALS),
  };
}

function handleBootstrap_() {
  const sheets = getSheets_();
  const items = readFullItems_(sheets);
  const dailyReports = readRecentReports_(sheets.reports, 14);
  const dailyPromoItems = readDailyPromoItems_(sheets.dailyDeals, items);
  return {
    items: items,
    dailyReports: dailyReports,
    dailyPromoItems: dailyPromoItems,
    syncedAt: new Date().toISOString(),
  };
}

function readFullItems_(sheets) {
  const masterRows = readDataRows_(sheets.master, MASTER_HEADERS.length);
  const historyRows = readDataRows_(sheets.history, HISTORY_HEADERS.length);

  const historyByItem = {};
  const matrixByItem = {};

  // 由舊到新掃描流水帳，建構各超市最新報價矩陣與最近歷史清單
  historyRows.forEach((r) => {
    const itemId = String(r[2] || '').trim();
    if (!itemId) return;
    const entry = {
      recordId: String(r[0] || ''),
      date: formatDateOnly_(r[1]),
      timestamp: String(r[1] || ''),
      store: String(r[5] || ''),
      effectivePrice: toNum_(r[6]),
      singlePrice: toNum_(r[7]),
      condition: String(r[8] || '單件價'),
      unitPriceLabel: String(r[9] || ''),
      source: String(r[10] || ''),
      email: String(r[11] || ''),
      notes: String(r[12] || ''),
    };
    if (!historyByItem[itemId]) historyByItem[itemId] = [];
    historyByItem[itemId].push(entry);

    if (entry.store && entry.effectivePrice > 0) {
      if (!matrixByItem[itemId]) matrixByItem[itemId] = {};
      matrixByItem[itemId][entry.store] = {
        price: entry.effectivePrice,
        singlePrice: entry.singlePrice || entry.effectivePrice,
        condition: entry.condition,
        updatedAt: entry.date,
      };
    }
  });

  return masterRows
    .filter((r) => r[0] && r[2])
    .map((r) => {
      const itemId = String(r[0]).trim();
      const hist = (historyByItem[itemId] || []).slice().reverse().slice(0, 15);
      return {
        itemId: itemId,
        category: String(r[1] || '其他'),
        name: String(r[2] || ''),
        spec: String(r[3] || ''),
        totalAmount: toNum_(r[4]) || '',
        unit: String(r[5] || '個'),
        favorite: r[6] === true || String(r[6]).toUpperCase() === 'TRUE',
        lowestPrice: toNum_(r[7]),
        lowestStore: String(r[8] || ''),
        lowestCondition: String(r[9] || '單件價'),
        unitPriceLabel: String(r[10] || ''),
        lowestUpdatedAt: formatDateOnly_(r[11]),
        onlinePromoPrice: toNum_(r[12]) || null,
        onlinePromoInfo: String(r[13] || ''),
        onlinePromoDate: formatDateOnly_(r[14]),
        storeMatrix: matrixByItem[itemId] || {},
        history: hist,
      };
    });
}

function readRecentReports_(reportSheet, limit) {
  const rows = readDataRows_(reportSheet, REPORT_HEADERS.length);
  return rows
    .filter((r) => r[0])
    .slice()
    .reverse()
    .slice(0, limit || 14)
    .map((r) => {
      const col5 = safeJsonParse_(r[4], {});
      const isRichPayload = col5 && !Array.isArray(col5) && typeof col5 === 'object';
      return {
        date: formatDateOnly_(r[0]),
        generatedAt: String(r[1] || ''),
        lowerPriceAlerts: safeJsonParse_(r[3], []),
        posters: isRichPayload && Array.isArray(col5.posters) ? col5.posters : [],
        storeWideOffers: isRichPayload && Array.isArray(col5.storeWideOffers) ? col5.storeWideOffers : [],
        plainSummary: String(r[5] || ''),
      };
    });
}

function readDailyPromoItems_(dailyDealsSheet, masterItems) {
  const rows = readDataRows_(dailyDealsSheet, DAILY_DEALS_HEADERS.length);
  const masterById = {};
  (masterItems || []).forEach((it) => {
    masterById[it.itemId] = it;
  });

  return rows
    .filter((r) => r[0] && r[4] && toNum_(r[6]) > 0)
    .map((r) => {
      const matchedId = String(r[13] || '').trim();
      const master = matchedId ? masterById[matchedId] : null;
      const effectivePrice = toNum_(r[6]);
      const originalPrice = toNum_(r[7]) || null;
      const savedAmount = toNum_(r[15]);
      const auditStatus = String(r[14] || '未在總本');
      return {
        dealId: String(r[0] || ''),
        date: formatDateOnly_(r[1]),
        store: String(r[2] || '其他店舖'),
        category: String(r[3] || '其他'),
        name: String(r[4] || ''),
        spec: String(r[5] || ''),
        effectivePrice: effectivePrice,
        originalPrice: originalPrice,
        promoCondition: String(r[8] || '特價'),
        validUntil: String(r[9] || ''),
        imageUrl: String(r[10] || ''),
        posterImageUrl: String(r[11] || ''),
        posterId: String(r[12] || ''),
        matchedItemId: matchedId,
        masterLowestPrice: master ? master.lowestPrice : null,
        masterLowestStore: master ? master.lowestStore : '',
        auditStatus: auditStatus,
        isLowerThanMaster: auditStatus.indexOf('破底價') !== -1 || savedAmount > 0,
        savedAmount: savedAmount,
      };
    });
}

function handleAddPrice_(record, userEmail) {
  if (!record || !record.name || !toNum_(record.effectivePrice)) {
    throw makeError_('缺少必要欄位：貨品名稱或折算入手單價', 'BAD_REQUEST');
  }

  const sheets = getSheets_();
  const now = new Date();
  const timestamp = Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd HH:mm:ss');
  const today = Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd');

  const name = String(record.name).trim();
  const category = String(record.category || '其他').trim();
  const spec = String(record.spec || '').trim();
  const totalAmount = toNum_(record.totalAmount) || '';
  const unit = String(record.unit || '個').trim();
  const store = String(record.store || '其他店舖').trim();
  const effectivePrice = round2_(toNum_(record.effectivePrice));
  const singlePrice = round2_(toNum_(record.singlePrice) || effectivePrice);
  const promoCondition = String(record.promoCondition || '單件價').trim();
  const inputMethod = String(record.inputMethod || '手動輸入').trim();
  const notes = String(record.notes || '').trim();
  const unitPriceLabel = computeUnitPriceLabel_(effectivePrice, totalAmount, unit);

  // 1. 尋找或新建「物品總本」對應列
  const masterData = readDataRows_(sheets.master, MASTER_HEADERS.length);
  let targetRowIdx = -1; // 1-based sheet row
  let itemId = String(record.itemId || '').trim();

  if (itemId) {
    for (let i = 0; i < masterData.length; i++) {
      if (String(masterData[i][0]).trim() === itemId) {
        targetRowIdx = i + 2;
        break;
      }
    }
  }

  if (targetRowIdx === -1) {
    // 產生新 ITEM-XXXX 編號
    const nextNumber = masterData.length + 1;
    itemId = 'ITEM-' + String(nextNumber).padStart(4, '0');
    sheets.master.appendRow([
      itemId,
      category,
      name,
      spec,
      totalAmount,
      unit,
      false,
      effectivePrice,
      store,
      promoCondition,
      unitPriceLabel,
      today,
      '',
      '',
      '',
    ]);
  } else {
    const existing = masterData[targetRowIdx - 2];
    const currentLowest = toNum_(existing[7]);
    const shouldUpdateLowest = !currentLowest || effectivePrice <= currentLowest;

    sheets.master.getRange(targetRowIdx, 2, 1, 5).setValues([[
      category || existing[1],
      name || existing[2],
      spec || existing[3],
      totalAmount || existing[4],
      unit || existing[5],
    ]]);

    if (shouldUpdateLowest) {
      sheets.master.getRange(targetRowIdx, 8, 1, 5).setValues([[
        effectivePrice,
        store,
        promoCondition,
        unitPriceLabel || existing[10],
        today,
      ]]);
    }
  }

  // 2. 寫入「價格歷史流水帳」
  const recordId = 'REC-' + Utilities.formatDate(now, 'Asia/Macau', 'yyyyMMddHHmmss');
  sheets.history.appendRow([
    recordId,
    timestamp,
    itemId,
    name,
    spec,
    store,
    effectivePrice,
    singlePrice,
    promoCondition,
    unitPriceLabel,
    inputMethod,
    userEmail || '',
    notes,
  ]);

  // 3. 更新「各超市橫向比價表」對應店舖數值、備註與全場最低價
  upsertMatrixRow_(sheets.matrix, {
    itemId: itemId,
    name: name,
    spec: spec,
    store: store,
    effectivePrice: effectivePrice,
    singlePrice: singlePrice,
    promoCondition: promoCondition,
    today: today,
  });

  const items = readFullItems_(sheets);
  const updatedItem = items.filter((it) => it.itemId === itemId)[0] || null;
  return { item: updatedItem, items: items };
}

/**
 * 批次寫入多筆報價（供「拆解小票」與「批量上傳多張價錢牌」使用）
 * 在單一 ScriptLock 內批量處理，20-30 件小票商品約 2-3 秒一次寫完三張表
 */
function handleAddPricesBatch_(records, userEmail) {
  if (!Array.isArray(records) || records.length === 0) {
    throw makeError_('缺少待寫入的商品紀錄清單', 'BAD_REQUEST');
  }
  if (records.length > 60) {
    throw makeError_('單次批次上限為 60 件商品，請分批儲存', 'BAD_REQUEST');
  }

  const sheets = getSheets_();
  const now = new Date();
  const baseStamp = Utilities.formatDate(now, 'Asia/Macau', 'yyyyMMddHHmmss');
  const timestamp = Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd HH:mm:ss');
  const today = Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd');

  const masterRows = readDataRows_(sheets.master, MASTER_HEADERS.length);
  const masterRowById = {};
  for (let i = 0; i < masterRows.length; i++) {
    const id = String(masterRows[i][0] || '').trim();
    if (id) masterRowById[id] = { rowIdx: i + 2, row: masterRows[i].slice() };
  }

  const matrixRows = readDataRows_(sheets.matrix, MATRIX_HEADERS.length);
  const matrixRowById = {};
  for (let i = 0; i < matrixRows.length; i++) {
    const id = String(matrixRows[i][0] || '').trim();
    if (id) matrixRowById[id] = { rowIdx: i + 2, row: matrixRows[i].slice() };
  }

  let nextMasterSeq = masterRows.length + 1;
  const newMasterRows = [];
  const newMatrixRows = [];
  const newHistoryRows = [];
  const matrixNotesQueue = [];
  let savedCount = 0;

  records.forEach(function (record, idx) {
    if (!record || !record.name) return;
    const effectivePrice = round2_(toNum_(record.effectivePrice));
    if (effectivePrice <= 0) return;

    const name = String(record.name).trim();
    const category = String(record.category || '其他').trim();
    const spec = String(record.spec || '').trim();
    const totalAmount = toNum_(record.totalAmount) || '';
    const unit = String(record.unit || '個').trim();
    const store = String(record.store || '其他店舖').trim();
    const singlePrice = round2_(toNum_(record.singlePrice) || effectivePrice);
    const promoCondition = String(record.promoCondition || '單件價').trim();
    const inputMethod = String(record.inputMethod || '小票批量匯入').trim();
    const notes = String(record.notes || '').trim();
    const unitPriceLabel = computeUnitPriceLabel_(effectivePrice, totalAmount, unit);

    let itemId = String(record.itemId || '').trim();
    const existingMaster = itemId ? masterRowById[itemId] : null;

    if (!existingMaster) {
      itemId = 'ITEM-' + String(nextMasterSeq).padStart(4, '0');
      nextMasterSeq++;
      const rowData = [
        itemId,
        category,
        name,
        spec,
        totalAmount,
        unit,
        false,
        effectivePrice,
        store,
        promoCondition,
        unitPriceLabel,
        today,
        '',
        '',
        '',
      ];
      const newRowIdx = 2 + masterRows.length + newMasterRows.length;
      newMasterRows.push(rowData);
      masterRowById[itemId] = { rowIdx: newRowIdx, row: rowData.slice(), isNew: true };
    } else {
      const mRow = existingMaster.row;
      mRow[1] = category || mRow[1];
      mRow[2] = name || mRow[2];
      mRow[3] = spec || mRow[3];
      mRow[4] = totalAmount || mRow[4];
      mRow[5] = unit || mRow[5];
      const currentLowest = toNum_(mRow[7]);
      if (!currentLowest || effectivePrice <= currentLowest) {
        mRow[7] = effectivePrice;
        mRow[8] = store;
        mRow[9] = promoCondition;
        mRow[10] = unitPriceLabel || mRow[10];
        mRow[11] = today;
      }
      if (!existingMaster.isNew) {
        sheets.master.getRange(existingMaster.rowIdx, 2, 1, 11).setValues([mRow.slice(1, 12)]);
      } else {
        const localIdx = existingMaster.rowIdx - 2 - masterRows.length;
        if (localIdx >= 0 && localIdx < newMasterRows.length) {
          newMasterRows[localIdx] = mRow.slice();
        }
      }
    }

    // 2. 紀錄流水帳列
    const recordId = 'REC-' + baseStamp + '-' + String(idx + 1).padStart(2, '0');
    newHistoryRows.push([
      recordId,
      timestamp,
      itemId,
      name,
      spec,
      store,
      effectivePrice,
      singlePrice,
      promoCondition,
      unitPriceLabel,
      inputMethod,
      userEmail || '',
      notes,
    ]);

    // 3. 更新橫向比價表列與備註
    let storeColOffset = TRACKED_STORES.indexOf(store);
    if (storeColOffset === -1) storeColOffset = TRACKED_STORES.indexOf('其他店舖');
    const storeCol = 6 + storeColOffset; // 1-based col

    const noteText =
      `店舖：${store}\n` +
      `折算入手價：MOP $${effectivePrice.toFixed(2)}\n` +
      `單買標價：MOP $${singlePrice.toFixed(2)}\n` +
      `優惠條件：${promoCondition}\n` +
      `更新日期：${today}`;

    const existingMatrix = matrixRowById[itemId];
    if (!existingMatrix) {
      const mRow = new Array(MATRIX_HEADERS.length).fill('');
      mRow[0] = itemId;
      mRow[1] = name;
      mRow[2] = spec;
      mRow[3] = effectivePrice;
      mRow[4] = store;
      mRow[storeCol - 1] = effectivePrice;
      const newMatRowIdx = 2 + matrixRows.length + newMatrixRows.length;
      newMatrixRows.push(mRow);
      matrixRowById[itemId] = { rowIdx: newMatRowIdx, row: mRow.slice(), isNew: true };
      matrixNotesQueue.push({ rowIdx: newMatRowIdx, col: storeCol, note: noteText });
    } else {
      const mRow = existingMatrix.row;
      mRow[1] = name;
      mRow[2] = spec;
      mRow[storeCol - 1] = effectivePrice;
      let minVal = Infinity;
      let minStore = '';
      for (let j = 0; j < TRACKED_STORES.length; j++) {
        const val = toNum_(mRow[5 + j]);
        if (val > 0 && val < minVal) {
          minVal = val;
          minStore = TRACKED_STORES[j];
        }
      }
      if (minVal < Infinity) {
        mRow[3] = minVal;
        mRow[4] = minStore;
      }
      if (!existingMatrix.isNew) {
        sheets.matrix.getRange(existingMatrix.rowIdx, 2, 1, MATRIX_HEADERS.length - 1).setValues([mRow.slice(1)]);
      } else {
        const localIdx = existingMatrix.rowIdx - 2 - matrixRows.length;
        if (localIdx >= 0 && localIdx < newMatrixRows.length) {
          newMatrixRows[localIdx] = mRow.slice();
        }
      }
      matrixNotesQueue.push({ rowIdx: existingMatrix.rowIdx, col: storeCol, note: noteText });
    }

    savedCount++;
  });

  if (newMasterRows.length > 0) {
    sheets.master
      .getRange(sheets.master.getLastRow() + 1, 1, newMasterRows.length, MASTER_HEADERS.length)
      .setValues(newMasterRows);
  }
  if (newMatrixRows.length > 0) {
    sheets.matrix
      .getRange(sheets.matrix.getLastRow() + 1, 1, newMatrixRows.length, MATRIX_HEADERS.length)
      .setValues(newMatrixRows);
  }
  if (newHistoryRows.length > 0) {
    sheets.history
      .getRange(sheets.history.getLastRow() + 1, 1, newHistoryRows.length, HISTORY_HEADERS.length)
      .setValues(newHistoryRows);
  }
  matrixNotesQueue.forEach(function (entry) {
    sheets.matrix.getRange(entry.rowIdx, entry.col).setNote(entry.note);
  });

  const items = readFullItems_(sheets);
  return { savedCount: savedCount, items: items };
}

function upsertMatrixRow_(matrixSheet, info) {
  const rows = readDataRows_(matrixSheet, MATRIX_HEADERS.length);
  let rowIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === info.itemId) {
      rowIndex = i + 2;
      break;
    }
  }

  let storeColOffset = TRACKED_STORES.indexOf(info.store);
  if (storeColOffset === -1) {
    storeColOffset = TRACKED_STORES.indexOf('其他店舖');
  }
  const storeCol = 6 + storeColOffset; // 1-based column (F = 6)

  if (rowIndex === -1) {
    const newRow = new Array(MATRIX_HEADERS.length).fill('');
    newRow[0] = info.itemId;
    newRow[1] = info.name;
    newRow[2] = info.spec;
    newRow[3] = info.effectivePrice;
    newRow[4] = info.store;
    newRow[storeCol - 1] = info.effectivePrice;
    matrixSheet.appendRow(newRow);
    rowIndex = matrixSheet.getLastRow();
  } else {
    matrixSheet.getRange(rowIndex, 2, 1, 2).setValues([[info.name, info.spec]]);
    matrixSheet.getRange(rowIndex, storeCol).setValue(info.effectivePrice);

    // 重新計算該列各超市全場最低價與最抵店舖
    const storeValues = matrixSheet.getRange(rowIndex, 6, 1, TRACKED_STORES.length).getValues()[0];
    let minVal = Infinity;
    let minStore = '';
    for (let j = 0; j < storeValues.length; j++) {
      const val = toNum_(storeValues[j]);
      if (val > 0 && val < minVal) {
        minVal = val;
        minStore = TRACKED_STORES[j];
      }
    }
    if (minVal < Infinity) {
      matrixSheet.getRange(rowIndex, 4, 1, 2).setValues([[minVal, minStore]]);
    }
  }

  // 在該超市儲存格寫入備註（顯示優惠條件、單買原價與更新日期）
  const noteText =
    `店舖：${info.store}\n` +
    `折算入手價：MOP $${info.effectivePrice.toFixed(2)}\n` +
    `單買標價：MOP $${info.singlePrice.toFixed(2)}\n` +
    `優惠條件：${info.promoCondition}\n` +
    `更新日期：${info.today}`;
  matrixSheet.getRange(rowIndex, storeCol).setNote(noteText);
}

function handleToggleFavorite_(payload) {
  const itemId = String(payload.itemId || '').trim();
  const favorite = Boolean(payload.favorite);
  const sheets = getSheets_();
  const rows = readDataRows_(sheets.master, MASTER_HEADERS.length);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === itemId) {
      sheets.master.getRange(i + 2, 7).setValue(favorite);
      return { itemId: itemId, favorite: favorite };
    }
  }
  throw makeError_(`找不到貨品：${itemId}`, 'NOT_FOUND');
}

function handlePromoteOnlineDeal_(payload, userEmail) {
  const itemId = String(payload.itemId || '').trim();
  const deal = payload.deal || {};
  const sheets = getSheets_();
  let target = null;

  if (itemId) {
    const rows = readDataRows_(sheets.master, MASTER_HEADERS.length);
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === itemId) {
        target = rows[i];
        break;
      }
    }
  }

  const effective = toNum_(deal.onlinePrice || deal.effectivePrice);
  const single = toNum_(deal.originalPrice) || effective;
  const store = String(deal.onlineStore || deal.store || '其他店舖');
  const name = target ? String(target[2]) : String(deal.itemName || deal.name || '').trim();
  const spec = target ? String(target[3]) : String(deal.spec || '').trim();
  const category = target ? String(target[1] || '其他') : String(deal.category || '其他');

  if (!name || effective <= 0) {
    throw makeError_('缺少有效貨品名稱或特價金額', 'BAD_REQUEST');
  }

  return handleAddPrice_(
    {
      itemId: target ? itemId : '',
      category: category,
      name: name,
      spec: spec,
      totalAmount: target ? toNum_(target[4]) || '' : '',
      unit: target ? String(target[5] || '個') : '個',
      store: store,
      singlePrice: single,
      effectivePrice: effective,
      promoCondition: String(deal.promoCondition || '日報特價收入'),
      inputMethod: target ? '日報核實轉入' : '日報收入總本',
      notes: `從每日優惠日報加入（原有效期：${deal.validUntil || '當期'}）`,
    },
    userEmail
  );
}

/* ==================== Gemini 貨架價錢牌 & 購物小票 AI 辨識 ==================== */

function callGeminiVisionJson_(prompt, imageBase64, mimeType, apiKey) {
  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest'];
  const errors = [];

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const genCfg = {
      temperature: 0.1,
      maxOutputTokens: 16384,
      responseMimeType: 'application/json',
    };
    if (model.indexOf('3.8') !== -1 || model.indexOf('latest') !== -1) {
      genCfg.thinkingConfig = { thinkingLevel: 'low' };
    }

    const body = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: imageBase64,
              },
            },
          ],
        },
      ],
      generationConfig: genCfg,
    };

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const resp = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-goog-api-key': apiKey,
      },
      payload: JSON.stringify(body),
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() === 200) {
      const json = JSON.parse(resp.getContentText());
      const parts =
        (json.candidates &&
          json.candidates[0] &&
          json.candidates[0].content &&
          json.candidates[0].content.parts) ||
        [];
      const textParts = parts.filter(function (p) {
        return p && !p.thought && p.text;
      });
      const text = textParts.length > 0 ? textParts[textParts.length - 1].text : '';
      if (text) {
        return parseGeminiJson_(text);
      }
      errors.push(`${model}: empty response`);
    } else {
      errors.push(`${model} HTTP ${resp.getResponseCode()}: ${resp.getContentText().slice(0, 160)}`);
    }
  }

  throw makeError_(`Gemini 圖片辨識失敗（${errors.join(' | ')}）`, 'OCR_FAILED');
}

function handleOcrLabel_(payload) {
  const imageBase64 = String(payload.imageBase64 || '').trim();
  if (!imageBase64) {
    throw makeError_('未提供圖片資料', 'BAD_REQUEST');
  }
  const mimeType = String(payload.mimeType || 'image/jpeg');
  const currentStore = String(payload.currentStore || '澳門超市');
  const itemsSummary = Array.isArray(payload.itemsSummary) ? payload.itemsSummary.slice(0, 120) : [];

  const apiKey = getScriptProp_('GEMINI_API_KEY', true);
  const prompt = [
    '你是專精澳門超級市場及藥房（來來、新苗、百佳、泰豐、宏基、大昌、萬寧、屈臣氏、非凡等）貨架價錢牌（Shelf Label）的 OCR 與格價助理。',
    `目前所在店舖：${currentStore}。`,
    '請仔細辨識這張貨架價錢牌圖片，回傳嚴格 JSON 物件（繁體中文為主，價格單位 MOP/HKD）：',
    '{',
    '  "name": "商品完整繁體中文名稱（含品牌與口味）",',
    '  "specText": "規格包裝文字，例如 250ml x 6包 或 5kg",',
    '  "totalAmount": 數值或null（將總容量/總重量換算為純數值，例如 250ml x 6 -> 1500，5kg -> 5000，4盒 -> 4）,',
    '  "unit": "ml" 或 "g" 或 "個",',
    '  "singlePrice": 單買一件標價數字（若牌上僅寫特價則填該價）,',
    '  "effectivePrice": 折算後最低單件入手價數字（例如 兩件$30 -> 15；買二送一原價$18 -> 12；第二件半價原價$20 -> 15）,',
    '  "promoType": "single" | "multi_total" | "buy_get_free" | "second_half" | "member",',
    '  "multiBuyQty": 若為多件優惠填件數否則null,',
    '  "multiBuyTotal": 若為多件共多少錢填總價否則null,',
    '  "promoCondition": "簡短條件標籤，例：單件價 / 買2件共$30 / 買2送1 / 會員價",',
    '  "category": "飲品乳製" | "糧油麵食" | "零食餅乾" | "凍肉急凍" | "藥房護理" | "家居清潔" | "其他",',
    '  "matchedItemId": "若與下方現有總本清單中某項為同款同規格商品，填其 id，否則填 \'\'",',
    '  "notes": "補充辨識細節（例如優惠期限或原價劃線）"',
    '}',
    '現有物品總本清單（供自動配對）：',
    JSON.stringify(itemsSummary),
  ].join('\n');

  return callGeminiVisionJson_(prompt, imageBase64, mimeType, apiKey);
}

/**
 * 澳門超市與藥房購物小票（收據）整單批量拆解
 * 精準扣除單品促銷、疊加多件優惠與跨口味合併滿減（如 $29/4件），算出每項商品實際淨入手單價
 */
function handleOcrReceipt_(payload) {
  const imageBase64 = String(payload.imageBase64 || '').trim();
  if (!imageBase64) {
    throw makeError_('未提供小票圖片資料', 'BAD_REQUEST');
  }
  const mimeType = String(payload.mimeType || 'image/jpeg');
  const defaultStore = String(payload.defaultStore || '其他店舖');
  const itemsSummary = Array.isArray(payload.itemsSummary) ? payload.itemsSummary.slice(0, 120) : [];

  const apiKey = getScriptProp_('GEMINI_API_KEY', true);
  const prompt = [
    '你是專精澳門超級市場及藥房購物小票（收據／單據）拆解的會計與格價專家。',
    '請仔細讀取這張澳門小票上的每一個貨品列，精準扣除所有促銷折扣，算出每項貨品「折後實際入手單件價 (MOP)」。',
    '核心拆解規則（極重要）：',
    '1. 自動辨識店舖名稱並歸類為以下標準值之一：來來 / 新苗 / 百佳/TASTE / 泰豐 / 宏基 / 大昌食品 / 成昌 / 非凡藥房 / 便民藥房 / 萬寧 / 屈臣氏 / 其他店舖（若看不清則填預設值：' + defaultStore + '），並抽出分店名稱（例如：石排灣、高士德）。',
    '2. 單品促銷扣除：若商品下方緊跟「單品促銷 優惠數量N -X.XX」，請將該商品金額減去折扣後再除以數量，得出 `effectivePrice`（四捨五入至 2 位小數），`singlePrice` 保留折扣前單價。',
    '3. 疊加多件優惠：若同一商品下方同時出現多行負數（例如先「單品促銷 -4.00」再「$21/2件 -0.60」），必須把所有折扣累加扣除（例：(25.60 - 4.00 - 0.60) / 2 = 10.50），`promoCondition` 寫「買2件共$21」。',
    '4. 跨口味合併多件優惠：若兩項同系列不同口味商品（例如合味道香辣海鮮 qty=2 + 合味道海鮮 qty=2）下方共用一行「$29/4件 -1.80」，請將該優惠均攤到參與的每一項商品上（例：每杯 effectivePrice = 29 / 4 = 7.25，`promoCondition` 寫「買4件共$29」）。',
    '5. 自動跳過非商品項目：如膠袋費、環保袋、抹零、合計、實付、找續、會員積分、支付方式。',
    '6. 同時讀出小票底部的「實際應付金額」填入 `receiptTotalPaid`（若小票被切斷沒拍到底部則填 null），方便前端幫用戶自動驗算總額。',
    '請只回傳嚴格 JSON 物件：',
    '{',
    '  "store": "新苗",',
    '  "branch": "石排灣",',
    '  "receiptDate": "YYYY-MM-DD 或空字串",',
    '  "receiptTotalPaid": 330.30,',
    '  "items": [',
    '    {',
    '      "name": "繁體中文商品名稱（去掉規格單位後保持乾淨好搜，例：維他低糖豆奶）",',
    '      "specText": "從品名拆出的規格容量，例：1L / 100g x 5包 / 969g",',
    '      "totalAmount": 1000,',
    '      "unit": "ml" 或 "g" 或 "個",',
    '      "qty": 2,',
    '      "singlePrice": 14.50,',
    '      "effectivePrice": 12.90,',
    '      "lineNetTotal": 25.80,',
    '      "promoCondition": "單品促銷 / 買2件共$21 / 買4件共$29 / 單件價",',
    '      "category": "飲品乳製" | "糧油麵食" | "零食餅乾" | "凍肉急凍" | "藥房護理" | "家居清潔" | "其他",',
    '      "matchedItemId": "若與下方總本同款同規格填其 id，否則填 \'\'"',
    '    }',
    '  ]',
    '}',
    '現有物品總本清單（供自動配對 matchedItemId）：',
    JSON.stringify(itemsSummary),
  ].join('\n');

  return callGeminiVisionJson_(prompt, imageBase64, mimeType, apiKey);
}

function parseGeminiJson_(text) {
  const cleaned = String(text)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

/* ==================== GitHub Actions 每日日報自動化端點 ==================== */

function handleAutomationGetItems_() {
  const sheets = getSheets_();
  const rows = readDataRows_(sheets.master, MASTER_HEADERS.length);
  const items = rows
    .filter((r) => r[0] && r[2])
    .map((r) => ({
      itemId: String(r[0]).trim(),
      category: String(r[1] || '其他'),
      name: String(r[2] || ''),
      spec: String(r[3] || ''),
      totalAmount: toNum_(r[4]) || null,
      unit: String(r[5] || '個'),
      lowestPrice: toNum_(r[7]),
      lowestStore: String(r[8] || ''),
      lowestCondition: String(r[9] || '單件價'),
    }));
  return { items: items };
}

function handleAutomationPublishReport_(payload) {
  const report = payload.report || {};
  const sheets = getSheets_();
  const now = new Date();
  const dateStr = String(report.date || Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd'));
  const generatedAt = String(
    report.generatedAt || Utilities.formatDate(now, 'Asia/Macau', 'yyyy-MM-dd HH:mm') + ' (澳門時間)'
  );
  const promoItems = Array.isArray(report.promoItems) ? report.promoItems : [];
  const alerts = Array.isArray(report.lowerPriceAlerts) ? report.lowerPriceAlerts : [];
  const posters = Array.isArray(report.posters) ? report.posters : [];
  const storeWideOffers = Array.isArray(report.storeWideOffers) ? report.storeWideOffers : [];
  const plainSummary = String(report.plainSummary || '');

  // 1. 覆蓋更新「每日特價明細」工作表（只保留最新當期有效精確特價）
  const lastDealRow = sheets.dailyDeals.getLastRow();
  if (lastDealRow > 1) {
    sheets.dailyDeals.getRange(2, 1, lastDealRow - 1, DAILY_DEALS_HEADERS.length).clearContent();
  }
  const validRows = promoItems
    .filter((item) => item && item.name && toNum_(item.effectivePrice) > 0)
    .map((item, idx) => [
      String(item.dealId || 'DEAL-' + String(idx + 1).padStart(3, '0')),
      dateStr,
      String(item.store || '其他店舖'),
      String(item.category || '其他'),
      String(item.name || ''),
      String(item.spec || ''),
      round2_(toNum_(item.effectivePrice)),
      toNum_(item.originalPrice) > 0 ? round2_(toNum_(item.originalPrice)) : '',
      String(item.promoCondition || '特價'),
      String(item.validUntil || ''),
      String(item.imageUrl || ''),
      String(item.posterImageUrl || ''),
      String(item.posterId || ''),
      String(item.matchedItemId || ''),
      String(item.auditStatus || '未在總本'),
      toNum_(item.savedAmount) > 0 ? round2_(toNum_(item.savedAmount)) : '',
    ]);
  if (validRows.length > 0) {
    sheets.dailyDeals.getRange(2, 1, validRows.length, DAILY_DEALS_HEADERS.length).setValues(validRows);
  }

  // 2. 寫入或覆蓋當日「優惠日報」總覽列（含海報畫廊與全店滿減小貼士，零外部連結）
  const reportRows = readDataRows_(sheets.reports, REPORT_HEADERS.length);
  let existingRow = -1;
  for (let i = 0; i < reportRows.length; i++) {
    if (formatDateOnly_(reportRows[i][0]) === dateStr) {
      existingRow = i + 2;
      break;
    }
  }

  const metaJson = JSON.stringify({
    posters: posters,
    storeWideOffers: storeWideOffers,
  });
  const rowValues = [
    dateStr,
    generatedAt,
    alerts.length,
    JSON.stringify(alerts),
    metaJson,
    plainSummary,
  ];
  if (existingRow > 0) {
    sheets.reports.getRange(existingRow, 1, 1, REPORT_HEADERS.length).setValues([rowValues]);
  } else {
    sheets.reports.appendRow(rowValues);
  }

  // 3. 雙軌並存寫入「物品總本」M~O 欄（嚴格不覆蓋 H 欄實測最低價！）
  const masterRows = readDataRows_(sheets.master, MASTER_HEADERS.length);
  const rowIndexById = {};
  for (let i = 0; i < masterRows.length; i++) {
    const id = String(masterRows[i][0] || '').trim();
    if (id) rowIndexById[id] = i + 2;
  }

  let updatedMasterCount = 0;
  alerts.forEach((a) => {
    const rIdx = rowIndexById[String(a.itemId || '').trim()];
    const onlinePrice = round2_(toNum_(a.onlinePrice));
    if (!rIdx || onlinePrice <= 0) return;

    const infoParts = [`${a.onlineStore || '網上優惠'} $${onlinePrice}`];
    const extra = [];
    if (a.promoCondition) extra.push(a.promoCondition);
    if (a.validUntil) extra.push(`至${a.validUntil}`);
    if (extra.length > 0) infoParts.push(`(${extra.join('・')})`);

    sheets.master.getRange(rIdx, 13, 1, 3).setValues([[onlinePrice, infoParts.join(' '), dateStr]]);
    updatedMasterCount++;
  });

  return {
    date: dateStr,
    promoItemsCount: validRows.length,
    postersCount: posters.length,
    alertsCount: alerts.length,
    updatedMasterCount: updatedMasterCount,
  };
}

/* ==================== 通用輔助函式 ==================== */

function readDataRows_(sheet, colCount) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  return sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
}

function toNum_(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const parsed = parseFloat(String(v || '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2_(n) {
  return Math.round(n * 100) / 100;
}

function formatDateOnly_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, 'Asia/Macau', 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function safeJsonParse_(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch (e) {
    return fallback;
  }
}

function computeUnitPriceLabel_(effectivePrice, totalAmount, unit) {
  const p = toNum_(effectivePrice);
  const amt = toNum_(totalAmount);
  if (p <= 0 || amt <= 0) return '';
  const u = String(unit || '').toLowerCase();
  if (u === 'ml' || u === '毫升') return `$${round2_((p / amt) * 100).toFixed(2)} / 100ml`;
  if (u === 'g' || u === '克') return `$${round2_((p / amt) * 100).toFixed(2)} / 100g`;
  return `$${round2_(p / amt).toFixed(2)} / ${unit || '個'}`;
}
