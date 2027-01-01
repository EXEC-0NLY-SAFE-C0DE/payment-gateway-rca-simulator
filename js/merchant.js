import { generateTraceId, signPayload } from './crypto.js';
import { writeLog } from './logger.js';

/**
 * Маскирует номер карты по стандарту PCI DSS (оставляет первые 4 и последние 4 цифры)
 */
function maskCardPan(rawPan) {
  const digits = rawPan.replace(/\D/g, '');
  if (digits.length < 8) return '****';
  return `${digits.slice(0, 4)}****${digits.slice(-4)}`;
}

/**
 * Собирает и подписывает исходящий платежный запрос на стороне Мерчанта
 */
export async function buildMerchantRequest({ silent = false } = {}) {
  const rawPan = document.getElementById('cardNumber').value;
  const expiry = document.getElementById('cardExpiry').value.trim();
  const orderId = document.getElementById('orderId').value.trim();
  const amount = Number(document.getElementById('orderAmount').value).toFixed(2);
  const shouldCorruptSig = document.getElementById('tamperSignature').checked;

  const traceId = generateTraceId();

  // Тело запроса с маскированным PAN для логов и превью
  const payload = {
    order_id: orderId,
    amount: amount,
    currency: 'USD',
    card_pan: maskCardPan(rawPan),
    card_expiry: expiry
  };

  let signature = await signPayload(payload);

  if (shouldCorruptSig) {
    signature = signature.slice(0, -6) + 'dead00';
  }

  const requestPacket = {
    headers: {
      'Content-Type': 'application/json',
      'X-Trace-Id': traceId,
      'X-Signature': signature
    },
    body: payload,
    _rawPan: rawPan // Сырой PAN для проверки алгоритмом Луна на шлюзе (в логи не пишется)
  };

  // В превью показываем только безопасную часть (headers + body без _rawPan)
  const previewEl = document.getElementById('merchantRequestPreview');
  if (previewEl) {
    previewEl.textContent = JSON.stringify(
      { headers: requestPacket.headers, body: requestPacket.body },
      null,
      2
    );
  }

  if (!silent) {
    writeLog({
      service: 'MERCHANT',
      level: shouldCorruptSig ? 'WARN' : 'INFO',
      traceId,
      message: shouldCorruptSig
        ? 'Created payment request with CORRUPTED HMAC signature'
        : 'Created and signed payment request',
      meta: { order_id: orderId, amount: `${amount} USD`, card: payload.card_pan }
    });
  }

  return requestPacket;
}
