/**
 * 價格折算、標準單位單價換算、模糊配對與現場「買唔買得過」紅綠燈判定
 */

export function roundPrice(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

export function formatMop(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '--';
  return `$${num.toFixed(num % 1 === 0 ? 1 : 2)}`;
}

/**
 * 依優惠條件自動計算折算後最低入手單件價與條件標籤
 */
export function calculateEffectivePrice({
  singlePrice = 0,
  promoType = 'single',
  multiBuyQty = 2,
  multiBuyTotal = 0,
  buyQty = 2,
  freeQty = 1,
  memberPrice = 0,
}) {
  const single = roundPrice(singlePrice);

  if (promoType === 'multi_total') {
    const qty = Math.max(2, parseInt(multiBuyQty, 10) || 2);
    const total = roundPrice(multiBuyTotal);
    if (total > 0) {
      return {
        effectivePrice: roundPrice(total / qty),
        promoCondition: `買${qty}件共$${total}`,
      };
    }
  }

  if (promoType === 'buy_get_free') {
    const buy = Math.max(1, parseInt(buyQty, 10) || 2);
    const free = Math.max(1, parseInt(freeQty, 10) || 1);
    if (single > 0) {
      return {
        effectivePrice: roundPrice((single * buy) / (buy + free)),
        promoCondition: `買${buy}送${free}`,
      };
    }
  }

  if (promoType === 'second_half') {
    if (single > 0) {
      return {
        effectivePrice: roundPrice((single * 1.5) / 2),
        promoCondition: '第2件半價',
      };
    }
  }

  if (promoType === 'member') {
    const mem = roundPrice(memberPrice || single);
    return {
      effectivePrice: mem,
      promoCondition: '會員價',
    };
  }

  return {
    effectivePrice: single,
    promoCondition: '單件價',
  };
}

/**
 * 換算每 100ml / 每 100g / 每單一入標準單位價
 */
export function calculateStandardUnitPrice(effectivePrice, totalAmount, unit) {
  const price = Number(effectivePrice);
  const amount = Number(totalAmount);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amount) || amount <= 0) {
    return '';
  }

  const normalizedUnit = (unit || '').trim().toLowerCase();
  if (normalizedUnit === 'ml' || normalizedUnit === '毫升') {
    const per100 = roundPrice((price / amount) * 100);
    return `$${per100.toFixed(2)} / 100ml`;
  }
  if (normalizedUnit === 'g' || normalizedUnit === '克') {
    const per100 = roundPrice((price / amount) * 100);
    return `$${per100.toFixed(2)} / 100g`;
  }
  const perOne = roundPrice(price / amount);
  return `$${perOne.toFixed(2)} / ${unit || '個'}`;
}

/**
 * 簡易規格文字解析器：例如 "250ml x 6包" -> { totalAmount: 1500, unit: "ml" }
 * "5kg" -> { totalAmount: 5000, unit: "g" }, "1.5L" -> { totalAmount: 1500, unit: "ml" }
 */
export function parseSpecSummary(specText) {
  if (!specText) return { totalAmount: '', unit: '個' };
  const text = String(specText).replace(/×/g, 'x').replace(/\s+/g, '');

  const multiMatch = text.match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml|克|公斤|毫升|公升)\s*[x\*]\s*(\d+)/i);
  if (multiMatch) {
    return convertUnitValue(parseFloat(multiMatch[1]) * parseInt(multiMatch[3], 10), multiMatch[2]);
  }

  const singleMatch = text.match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml|克|公斤|毫升|公升)/i);
  if (singleMatch) {
    return convertUnitValue(parseFloat(singleMatch[1]), singleMatch[2]);
  }

  const countMatch = text.match(/(\d+)\s*(包|盒|罐|支|卷|片|粒|個|袋|條)/);
  if (countMatch) {
    return { totalAmount: parseInt(countMatch[1], 10), unit: '個' };
  }

  return { totalAmount: '', unit: '個' };
}

function convertUnitValue(val, rawUnit) {
  const u = rawUnit.toLowerCase();
  if (u === 'kg' || u === '公斤') return { totalAmount: Math.round(val * 1000), unit: 'g' };
  if (u === 'g' || u === '克') return { totalAmount: Math.round(val), unit: 'g' };
  if (u === 'l' || u === '公升') return { totalAmount: Math.round(val * 1000), unit: 'ml' };
  if (u === 'ml' || u === '毫升') return { totalAmount: Math.round(val), unit: 'ml' };
  return { totalAmount: Math.round(val), unit: '個' };
}

/**
 * 現場「買唔買得過」即時紅綠燈判定
 */
export function evaluatePriceVerdict(candidatePrice, matchedItem, currentStore = '') {
  const price = roundPrice(candidatePrice);
  if (price <= 0) {
    return null;
  }

  if (!matchedItem || !Number.isFinite(Number(matchedItem.lowestPrice)) || Number(matchedItem.lowestPrice) <= 0) {
    return {
      level: 'new_item',
      badgeText: '🆕 新建總本紀錄',
      detailText: `將紀錄 ${currentStore ? `${currentStore} ` : ''}${formatMop(price)} 作為首次基準最低價`,
      diffAmount: 0,
    };
  }

  const lowest = roundPrice(matchedItem.lowestPrice);
  const diff = roundPrice(price - lowest);
  const absDiff = Math.abs(diff);
  const pct = lowest > 0 ? Math.round((absDiff / lowest) * 100) : 0;
  const bestStore = matchedItem.lowestStore || '總本紀錄';

  if (diff < -0.01) {
    return {
      level: 'new_low',
      badgeText: `🔥 破歷史新低！買得過！`,
      detailText: `比原最低價【${bestStore} ${formatMop(lowest)}】再平 ${formatMop(absDiff)}（-${pct}%）`,
      diffAmount: diff,
    };
  }

  if (Math.abs(diff) <= 0.01) {
    return {
      level: 'tie_low',
      badgeText: `✅ 追平歷史最低價`,
      detailText: `與【${bestStore} ${formatMop(lowest)}】同價，可以入手`,
      diffAmount: 0,
    };
  }

  if (pct <= 6) {
    return {
      level: 'close',
      badgeText: `🟡 略高於最低價（+${formatMop(absDiff)}）`,
      detailText: `比【${bestStore} ${formatMop(lowest)}】貴 ${formatMop(absDiff)}（+${pct}%），急用可買`,
      diffAmount: diff,
    };
  }

  return {
    level: 'expensive',
    badgeText: `⚠️ 買唔過！偏貴 ${formatMop(absDiff)}`,
    detailText: `比【${bestStore} ${formatMop(lowest)}】貴 ${formatMop(absDiff)}（+${pct}%），建議格價再買`,
    diffAmount: diff,
  };
}

export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s\-_\/()（）【】\[\].,，。·x×\*]+/g, '')
    .trim();
}

/**
 * 依名稱與規格在物品總本中尋找最佳模糊配對
 */
export function findBestMatchingItem(queryName, querySpec, items = []) {
  const targetName = normalizeText(queryName);
  const targetSpec = normalizeText(querySpec);
  if (!targetName || !Array.isArray(items) || items.length === 0) return null;

  let best = null;
  let bestScore = 0;

  for (const item of items) {
    const itemName = normalizeText(item.name);
    const itemSpec = normalizeText(item.spec);
    if (!itemName) continue;

    let score = 0;
    if (itemName === targetName) {
      score += 100;
    } else if (itemName.includes(targetName) || targetName.includes(itemName)) {
      score += 65;
    } else {
      // Character bigram overlap for Traditional Chinese supermarket names
      const overlap = bigramSimilarity(targetName, itemName);
      score += Math.round(overlap * 80);
    }

    if (targetSpec && itemSpec) {
      if (itemSpec === targetSpec) score += 25;
      else if (itemSpec.includes(targetSpec) || targetSpec.includes(itemSpec)) score += 12;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore >= 42 ? best : null;
}

function bigramSimilarity(a, b) {
  if (a.length < 2 || b.length < 2) {
    return a === b ? 1 : 0;
  }
  const gramsA = new Set();
  for (let i = 0; i < a.length - 1; i++) gramsA.add(a.slice(i, i + 2));
  let hit = 0;
  const gramsB = new Set();
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    gramsB.add(g);
    if (gramsA.has(g)) hit++;
  }
  return (2 * hit) / (gramsA.size + gramsB.size);
}
