// Секретный ключ для подписи запросов между Мерчантом и Шлюзом
const MERCHANT_SECRET_KEY = 'sk_sandbox_9f8e7d6c5b4a3f2e1d0c';

/**
 * Генерирует сквозной X-Trace-Id для отслеживания запроса по всем узлам
 */
export function generateTraceId() {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().split('-')[0]
      : Math.random().toString(16).substring(2, 10);
  const timePart = Date.now().toString(16).slice(-4);
  return `trc-${timePart}-${randomPart}`;
}


/**
 * Генерирует случайный Order ID (например, ORD-4829)
 */
export function generateOrderId() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${num}`;
}

/**
 * Считает настоящий HMAC-SHA256 от объекта payload с использованием секретного ключа
 */
export async function signPayload(payload, secret = MERCHANT_SECRET_KEY) {
  const sortedKeys = Object.keys(payload).sort();
  const canonicalString = sortedKeys
    .map((key) => `${key}=${payload[key]}`)
    .join('&');

  // Если доступен Web Crypto API (HTTPS или localhost) — считаем честный HMAC-SHA256
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret);
    const messageData = encoder.encode(canonicalString);

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const signatureBuffer = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
    const hashArray = Array.from(new Uint8Array(signatureBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Запасной детерминированный хеш для незащищенного HTTP (не-localhost)
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const fullStr = `${secret}:${canonicalString}`;
  for (let i = 0; i < fullStr.length; i++) {
    const ch = fullStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).repeat(4);
}

/**
 * Проверяет валидность входящей подписи на стороне Шлюза
 */
export async function verifySignature(payload, incomingSignature) {
  const expectedSignature = await signPayload(payload);
  return expectedSignature === incomingSignature;
}

/**
 * Проверяет номер карты (сырой PAN) по алгоритму Луна (Luhn checksum)
 */
export function isValidLuhn(rawPan) {
  const digits = rawPan.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;

  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits.charAt(i), 10);

    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }

    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}
