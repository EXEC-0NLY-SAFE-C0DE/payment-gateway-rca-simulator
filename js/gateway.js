import { verifySignature, isValidLuhn } from './crypto.js';
import { evaluateRiskAndLimits } from './risk.js';
import { writeLog } from './logger.js';
import { sendToProvider } from './provider.js';

const transactionsLedger = [];

/**
 * Управляет визуальными индикаторами проверок в шапке Шлюза через объект состояний
 * Неуказанные ключи автоматически сбрасываются в 'idle'
 */
export function setGatewayChecks({
  hmac = 'idle',
  idemp = 'idle',
  luhn = 'idle',
  risk = 'idle',
  route = 'idle'
} = {}) {
  const applyState = (id, state) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('ok', 'fail');
    if (state === 'ok') el.classList.add('ok');
    if (state === 'fail') el.classList.add('fail');
  };

  applyState('checkHmac', hmac);
  applyState('checkIdempotency', idemp);
  applyState('checkLuhn', luhn);
  applyState('checkRisk', risk);
  applyState('checkRoute', route);
}

/**
 * Отрисовывает таблицу транзакций в центральной колонке
 */
export function renderLedger() {
  const tbody = document.getElementById('txTableBody');
  if (!tbody) return;

  if (transactionsLedger.length === 0) {
    tbody.innerHTML = `
      <tr class="empty-row">
        <td colspan="4">No transactions yet. Submit a payment on the left.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = [...transactionsLedger]
    .reverse()
    .map(
      (tx) => `
      <tr data-trace="${tx.traceId}" title="Click to filter logs by ${tx.traceId}">
        <td><strong>${tx.orderId}</strong></td>
        <td>${tx.amount} ${tx.currency}</td>
        <td><span class="badge-status status-${tx.status}">${tx.status}</span></td>
        <td style="color: #60a5fa;">${tx.traceId}</td>
      </tr>
    `
    )
    .join('');
}

function updateTransactionStatus(orderId, newStatus) {
  const tx = transactionsLedger.find((item) => item.orderId === orderId);
  if (tx) {
    tx.status = newStatus;
    renderLedger();
  }
}

/**
 * Главный обработчик входящего платежа на стороне Шлюза
 */
export async function processGatewayPayment(requestPacket) {
  const { headers, body, _rawPan } = requestPacket;
  const traceId = headers['X-Trace-Id'];
  const incomingSig = headers['X-Signature'];

  setGatewayChecks();

  writeLog({
    service: 'GATEWAY',
    level: 'INFO',
    traceId,
    message: 'Incoming POST /api/v1/payments received. Verifying HMAC signature...'
  });

  // ШАГ 1: Проверка криптографической подписи X-Signature
  const isSigValid = await verifySignature(body, incomingSig);
  if (!isSigValid) {
    setGatewayChecks({ hmac: 'fail' });
    writeLog({
      service: 'GATEWAY',
      level: 'ERROR',
      traceId,
      message: 'HTTP 401 Unauthorized: Invalid X-Signature! Request rejected before routing.',
      meta: { order_id: body.order_id }
    });
    return;
  }

  // ШАГ 2: Проверка идемпотентности (дубликаты по Order ID)
  const existingTx = transactionsLedger.find((tx) => tx.orderId === body.order_id);
  if (existingTx) {
    setGatewayChecks({ hmac: 'ok', idemp: 'fail' });
    writeLog({
      service: 'GATEWAY',
      level: 'WARN',
      traceId,
      message: `HTTP 409 Conflict: Duplicate Order ID "${body.order_id}" detected. Returning cached status (${existingTx.status}).`,
      meta: { original_trace_id: existingTx.traceId }
    });
    return;
  }

  // ШАГ 3: Проверка номера карты по алгоритму Луна (Luhn Check)
  if (!isValidLuhn(_rawPan)) {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'fail' });
    writeLog({
      service: 'GATEWAY',
      level: 'ERROR',
      traceId,
      message: 'HTTP 400 Bad Request: Invalid card number (Luhn checksum failed). Rejected at gateway.',
      meta: { order_id: body.order_id, card_pan: body.card_pan }
    });
    return;
  }

  // ШАГ 4: Проверка лимитов суммы и антифрод-списка карт
  const riskCheck = evaluateRiskAndLimits(body.amount, _rawPan);
  if (!riskCheck.allowed) {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'ok', risk: 'fail' });
    writeLog({
      service: 'GATEWAY',
      level: 'ERROR',
      traceId,
      message: `HTTP ${riskCheck.httpCode} ${riskCheck.code}: ${riskCheck.reason}`,
      meta: { order_id: body.order_id, amount: body.amount, card_pan: body.card_pan }
    });
    return;
  }

  // ШАГ 5: Регистрация транзакции в БД шлюза со статусом PENDING
  const newTx = {
    orderId: body.order_id,
    amount: body.amount,
    currency: body.currency,
    status: 'PENDING',
    traceId
  };
  transactionsLedger.push(newTx);
  renderLedger();

  writeLog({
    service: 'GATEWAY',
    level: 'INFO',
    traceId,
    message: 'All gateway checks passed (HMAC, Idempotency, Luhn, Risk). Saved as PENDING. Routing to provider...',
    meta: { order_id: body.order_id }
  });

  // ШАГ 6: Маршрутизация запроса во внешний Провайдер
  const providerResult = await sendToProvider({
    traceId,
    orderId: body.order_id,
    amount: body.amount,
    currency: body.currency,
    cardPan: body.card_pan
  });

  if (providerResult.httpCode === 200) {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'ok', risk: 'ok', route: 'ok' });
    updateTransactionStatus(body.order_id, 'SUCCESS');
    writeLog({
      service: 'GATEWAY',
      level: 'OK',
      traceId,
      message: 'Provider confirmed payment (200 OK). Transaction finalized as SUCCESS.',
      meta: { order_id: body.order_id, provider_tx_id: providerResult.providerTxId }
    });
  } else if (providerResult.httpCode === 202) {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'ok', risk: 'ok', route: 'ok' });
    writeLog({
      service: 'GATEWAY',
      level: 'WARN',
      traceId,
      message: 'Provider accepted payment asynchronously (202 Accepted). Waiting for Webhook callback...',
      meta: { order_id: body.order_id }
    });
  } else if (providerResult.httpCode === 504) {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'ok', risk: 'ok', route: 'fail' });
    updateTransactionStatus(body.order_id, 'FAILED');
    writeLog({
      service: 'GATEWAY',
      level: 'ERROR',
      traceId,
      message: 'HTTP 504 Gateway Timeout: Upstream provider did not respond. Marked as FAILED.',
      meta: { order_id: body.order_id }
    });
  } else {
    setGatewayChecks({ hmac: 'ok', idemp: 'ok', luhn: 'ok', risk: 'ok', route: 'fail' });
    updateTransactionStatus(body.order_id, 'DECLINED');
    writeLog({
      service: 'GATEWAY',
      level: 'ERROR',
      traceId,
      message: `Provider declined payment (${providerResult.httpCode} ${providerResult.errorCode}). Marked as DECLINED.`,
      meta: { order_id: body.order_id, reason: providerResult.message }
    });
  }
}

export function handleProviderWebhook(webhookPayload) {
  const { trace_id: traceId, order_id: orderId, status, provider_tx_id: providerTxId } = webhookPayload;

  writeLog({
    service: 'GATEWAY',
    level: 'INFO',
    traceId,
    message: 'Incoming POST /api/v1/webhooks/provider received. Verifying callback & updating ledger...',
    meta: { order_id: orderId, status }
  });

  if (status === 'APPROVED') {
    updateTransactionStatus(orderId, 'SUCCESS');
    writeLog({
      service: 'GATEWAY',
      level: 'OK',
      traceId,
      message: 'Webhook processed. Transaction status updated: PENDING -> SUCCESS.',
      meta: { order_id: orderId, provider_tx_id: providerTxId }
    });
  }
}

export function clearLedger() {
  transactionsLedger.length = 0;
  setGatewayChecks();
  renderLedger();
}
