/**
 * 澳門超市格價王 - 真實澳門物價 Demo 預覽數據
 * 讓使用者在完成 Google Cloud OAuth 與 GAS 設定前，亦可即時體驗完整查詢、紅綠燈判定、橫向比價與優惠日報介面。
 */

function todayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createInitialDemoState() {
  const today = todayStr();

  const items = [
    {
      itemId: 'ITEM-0001',
      category: '飲品乳製',
      name: '維他檸檬茶（原味）',
      spec: '250ml x 6包',
      totalAmount: 1500,
      unit: 'ml',
      favorite: true,
      lowestPrice: 16.5,
      lowestStore: '來來',
      lowestCondition: '買2件共$33',
      unitPriceLabel: '$1.10 / 100ml',
      lowestUpdatedAt: today,
      onlinePromoPrice: 15.9,
      onlinePromoInfo: '百佳/TASTE $15.9 (買2排計・本週特價)',
      onlinePromoDate: today,
      storeMatrix: {
        '來來': { price: 16.5, singlePrice: 18.5, condition: '買2件共$33', updatedAt: today },
        '新苗': { price: 17.5, singlePrice: 17.5, condition: '單件價', updatedAt: '2026-12-12' },
        '百佳/TASTE': { price: 18.9, singlePrice: 18.9, condition: '單件價', updatedAt: '2026-12-10' },
        '泰豐': { price: 17.0, singlePrice: 17.0, condition: '單件價', updatedAt: '2026-12-09' },
      },
      history: [
        { date: today, store: '來來', effectivePrice: 16.5, singlePrice: 18.5, condition: '買2件共$33', source: '拍照AI辨識' },
        { date: '2026-12-12', store: '新苗', effectivePrice: 17.5, singlePrice: 17.5, condition: '單件價', source: '手動輸入' },
        { date: '2026-12-10', store: '百佳/TASTE', effectivePrice: 18.9, singlePrice: 18.9, condition: '單件價', source: '手動輸入' },
      ],
    },
    {
      itemId: 'ITEM-0002',
      category: '糧油麵食',
      name: '出前一丁麻油味即食麵',
      spec: '100g x 5包裝',
      totalAmount: 500,
      unit: 'g',
      favorite: true,
      lowestPrice: 19.5,
      lowestStore: '新苗',
      lowestCondition: '單件價',
      unitPriceLabel: '$3.90 / 100g',
      lowestUpdatedAt: '2026-12-13',
      onlinePromoPrice: 17.9,
      onlinePromoInfo: '來來 $17.9 (雙週DM特價・至12/24)',
      onlinePromoDate: today,
      storeMatrix: {
        '來來': { price: 20.5, singlePrice: 20.5, condition: '單件價', updatedAt: '2026-12-11' },
        '新苗': { price: 19.5, singlePrice: 19.5, condition: '單件價', updatedAt: '2026-12-13' },
        '百佳/TASTE': { price: 21.9, singlePrice: 21.9, condition: '單件價', updatedAt: '2026-12-08' },
        '宏基': { price: 19.8, singlePrice: 19.8, condition: '單件價', updatedAt: '2026-12-07' },
      },
      history: [
        { date: '2026-12-13', store: '新苗', effectivePrice: 19.5, singlePrice: 19.5, condition: '單件價', source: '拍照AI辨識' },
        { date: '2026-12-11', store: '來來', effectivePrice: 20.5, singlePrice: 20.5, condition: '單件價', source: '手動輸入' },
      ],
    },
    {
      itemId: 'ITEM-0003',
      category: '糧油麵食',
      name: '金象牌頂上茉莉香米',
      spec: '5kg 袋裝',
      totalAmount: 5000,
      unit: 'g',
      favorite: true,
      lowestPrice: 68.0,
      lowestStore: '泰豐',
      lowestCondition: '單件價',
      unitPriceLabel: '$1.36 / 100g',
      lowestUpdatedAt: '2026-12-10',
      onlinePromoPrice: null,
      onlinePromoInfo: '',
      onlinePromoDate: '',
      storeMatrix: {
        '來來': { price: 72.5, singlePrice: 72.5, condition: '單件價', updatedAt: '2026-12-11' },
        '新苗': { price: 70.0, singlePrice: 70.0, condition: '單件價', updatedAt: '2026-12-12' },
        '百佳/TASTE': { price: 74.9, singlePrice: 74.9, condition: '單件價', updatedAt: '2026-12-09' },
        '泰豐': { price: 68.0, singlePrice: 68.0, condition: '單件價', updatedAt: '2026-12-10' },
      },
      history: [
        { date: '2026-12-10', store: '泰豐', effectivePrice: 68.0, singlePrice: 68.0, condition: '單件價', source: '拍照AI辨識' },
      ],
    },
    {
      itemId: 'ITEM-0004',
      category: '飲品乳製',
      name: '明治頂級鮮牛奶',
      spec: '946ml 屋仔盒',
      totalAmount: 946,
      unit: 'ml',
      favorite: false,
      lowestPrice: 21.5,
      lowestStore: '百佳/TASTE',
      lowestCondition: '買2件共$43',
      unitPriceLabel: '$2.27 / 100ml',
      lowestUpdatedAt: '2026-12-14',
      onlinePromoPrice: null,
      onlinePromoInfo: '',
      onlinePromoDate: '',
      storeMatrix: {
        '來來': { price: 23.5, singlePrice: 23.5, condition: '單件價', updatedAt: '2026-12-12' },
        '新苗': { price: 22.9, singlePrice: 22.9, condition: '單件價', updatedAt: '2026-12-13' },
        '百佳/TASTE': { price: 21.5, singlePrice: 24.5, condition: '買2件共$43', updatedAt: '2026-12-14' },
      },
      history: [
        { date: '2026-12-14', store: '百佳/TASTE', effectivePrice: 21.5, singlePrice: 24.5, condition: '買2件共$43', source: '拍照AI辨識' },
      ],
    },
    {
      itemId: 'ITEM-0005',
      category: '家居清潔',
      name: 'Tempo 盒裝面紙（無味）',
      spec: '4盒裝',
      totalAmount: 4,
      unit: '個',
      favorite: true,
      lowestPrice: 24.0,
      lowestStore: '非凡藥房',
      lowestCondition: '單件價',
      unitPriceLabel: '$6.00 / 個',
      lowestUpdatedAt: '2026-12-12',
      onlinePromoPrice: 22.5,
      onlinePromoInfo: '便民藥房 $22.5 (買2條平均價・週末優惠)',
      onlinePromoDate: today,
      storeMatrix: {
        '來來': { price: 27.9, singlePrice: 27.9, condition: '單件價', updatedAt: '2026-12-11' },
        '百佳/TASTE': { price: 28.5, singlePrice: 28.5, condition: '單件價', updatedAt: '2026-12-10' },
        '非凡藥房': { price: 24.0, singlePrice: 24.0, condition: '單件價', updatedAt: '2026-12-12' },
        '萬寧': { price: 26.5, singlePrice: 26.5, condition: '會員價', updatedAt: '2026-12-09' },
      },
      history: [
        { date: '2026-12-12', store: '非凡藥房', effectivePrice: 24.0, singlePrice: 24.0, condition: '單件價', source: '手動輸入' },
      ],
    },
    {
      itemId: 'ITEM-0006',
      category: '藥房護理',
      name: '舒適達專業修復抗敏牙膏',
      spec: '100g 單支裝',
      totalAmount: 100,
      unit: 'g',
      favorite: false,
      lowestPrice: 34.5,
      lowestStore: '萬寧',
      lowestCondition: '買2件共$69',
      unitPriceLabel: '$34.50 / 100g',
      lowestUpdatedAt: '2026-12-11',
      onlinePromoPrice: null,
      onlinePromoInfo: '',
      onlinePromoDate: '',
      storeMatrix: {
        '萬寧': { price: 34.5, singlePrice: 42.9, condition: '買2件共$69', updatedAt: '2026-12-11' },
        '屈臣氏': { price: 36.0, singlePrice: 43.0, condition: '會員價', updatedAt: '2026-12-09' },
        '非凡藥房': { price: 35.0, singlePrice: 35.0, condition: '單件價', updatedAt: '2026-12-10' },
        '來來': { price: 39.9, singlePrice: 39.9, condition: '單件價', updatedAt: '2026-12-08' },
      },
      history: [
        { date: '2026-12-11', store: '萬寧', effectivePrice: 34.5, singlePrice: 42.9, condition: '買2件共$69', source: '拍照AI辨識' },
      ],
    },
  ];

  const dailyReports = [
    {
      date: today,
      generatedAt: `${today} 08:02 (澳門時間)`,
      lowerPriceAlerts: [
        {
          itemId: 'ITEM-0002',
          itemName: '出前一丁麻油味即食麵',
          spec: '100g x 5包裝',
          masterLowestPrice: 19.5,
          masterLowestStore: '新苗',
          onlinePrice: 17.9,
          onlineStore: '來來',
          promoCondition: '雙週DM特價',
          validUntil: '2026-12-24',
          savedAmount: 1.6,
        },
        {
          itemId: 'ITEM-0005',
          itemName: 'Tempo 盒裝面紙（無味）',
          spec: '4盒裝',
          masterLowestPrice: 24.0,
          masterLowestStore: '非凡藥房',
          onlinePrice: 22.5,
          onlineStore: '便民藥房',
          promoCondition: '買2條平均價',
          validUntil: '2026-12-20',
          savedAmount: 1.5,
        },
        {
          itemId: 'ITEM-0001',
          itemName: '維他檸檬茶（原味）',
          spec: '250ml x 6包',
          masterLowestPrice: 16.5,
          masterLowestStore: '來來',
          onlinePrice: 15.9,
          onlineStore: '百佳/TASTE',
          promoCondition: '買2排計',
          validUntil: '2026-12-21',
          savedAmount: 0.6,
        },
      ],
      storeSummaries: [
        {
          store: '來來',
          highlights: [
            '雙週特價 DM：出前一丁 5包裝 $17.9、獅球嘜花生油 3支裝 $99.9',
            'MPay 週末消費滿 $200 即減 $10（限量領券）',
          ],
          sourceUrl: 'https://www.royalsupermarket.com.mo',
        },
        {
          store: '新苗',
          highlights: [
            '鮮果及急凍肉類專場：智利車厘子、美國急凍肥牛片限時特惠',
            '銀聯手機閃付滿 $150 享隨機立減優惠',
          ],
          sourceUrl: 'http://www.sanmiu.com',
        },
        {
          store: '百佳/TASTE',
          highlights: [
            '易賞錢會員本週精選：維他飲品 6包裝 2排 $31.8（折算 $15.9/排）',
            '逢星期三長者日指定貨品 9 折優惠',
          ],
          sourceUrl: 'https://www.pns.hk',
        },
        {
          store: '藥房護理（萬寧/屈臣氏/非凡/便民）',
          highlights: [
            '便民藥房週末紙品特價：Tempo 4盒裝 2條 $45（折算 $22.5/條）',
            '萬寧出位價：個人護理指定牙膏買 2 件再送濕紙巾',
          ],
          sourceUrl: 'https://www.consumer.gov.mo',
        },
        {
          store: '消委會物價情報站',
          highlights: [
            '本週全澳超市物價專項調查已更新，食米與食用油價差高達 15%',
          ],
          sourceUrl: 'https://www.consumer.gov.mo',
        },
      ],
      plainSummary: '今日共核對出 3 件破底價貨品，最高單件可慳 $1.6（出前一丁於來來特價 $17.9）。',
    },
  ];

  return {
    items,
    dailyReports,
    syncedAt: new Date().toISOString(),
  };
}

/**
 * Demo 模式模擬拍貨架 Label AI 辨識結果
 */
export function simulateDemoOcr(currentStore = '來來', items = []) {
  const samplePool = [
    {
      name: '出前一丁麻油味即食麵',
      specText: '100g x 5包裝',
      totalAmount: 500,
      unit: 'g',
      singlePrice: 20.5,
      effectivePrice: 17.9,
      promoType: 'single',
      promoCondition: '特價單件',
      category: '糧油麵食',
      matchedItemId: items.find((i) => i.name.includes('出前一丁'))?.itemId || '',
      notes: `[Demo 模擬辨識] 已從 ${currentStore} 貨架價錢牌讀取特價標示`,
    },
    {
      name: '維他檸檬茶（原味）',
      specText: '250ml x 6包',
      totalAmount: 1500,
      unit: 'ml',
      singlePrice: 19.9,
      effectivePrice: 18.5,
      promoType: 'multi_total',
      multiBuyQty: 2,
      multiBuyTotal: 37.0,
      promoCondition: '買2件共$37',
      category: '飲品乳製',
      matchedItemId: items.find((i) => i.name.includes('維他檸檬茶'))?.itemId || '',
      notes: `[Demo 模擬辨識] 辨識到兩件特價牌（$37/2排）`,
    },
  ];
  return samplePool[Math.floor(Math.random() * samplePool.length)];
}
