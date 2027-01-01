// Настройки лимитов шлюза и черный список карт (Blacklist)
export const GATEWAY_RULES = {
  minAmount: 10.00,
  maxAmount: 5000.00,
  blockedPans: [
    '4276000000006667', // Тестовая фрод-карта (проходит Луна, но в черном списке)
    '5469000000009996'
  ]
};

/**
 * Проверяет лимиты суммы и черный список карт
 */
export function evaluateRiskAndLimits(amount, rawPan) {
  const numAmount = Number(amount);
  const cleanPan = rawPan.replace(/\D/g, '');

  // 1. Проверка минимальной и максимальной суммы
  if (numAmount < GATEWAY_RULES.minAmount) {
    return {
      allowed: false,
      httpCode: 422,
      code: 'AMOUNT_TOO_LOW',
      reason: `Amount ${numAmount} USD is below gateway minimum (${GATEWAY_RULES.minAmount} USD)`
    };
  }

  if (numAmount > GATEWAY_RULES.maxAmount) {
    return {
      allowed: false,
      httpCode: 422,
      code: 'LIMIT_EXCEEDED',
      reason: `Amount ${numAmount} USD exceeds gateway maximum (${GATEWAY_RULES.maxAmount} USD)`
    };
  }

  // 2. Антифрод: проверка номера карты по черному списку
  if (GATEWAY_RULES.blockedPans.includes(cleanPan)) {
    return {
      allowed: false,
      httpCode: 403,
      code: 'ANTIFRAUD_BLACKLIST',
      reason: 'Card PAN is listed in gateway antifraud blacklist'
    };
  }

  return { allowed: true };
}
