import { writeLog } from './logger.js';
import { handleProviderWebhook } from './gateway.js';

/**
 * Вспомогательная функция имитации сетевой задержки (в миллисекундах)
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Обновляет окно сырого JSON-ответа в правой колонке Провайдера
 */
function renderProviderResponse(httpCode, responseBody) {
  const tagEl = document.getElementById('providerHttpTag');
  const preEl = document.getElementById('providerResponsePreview');

  if (tagEl) {
    tagEl.textContent = `HTTP ${httpCode}`;
  }
  if (preEl) {
    preEl.textContent = JSON.stringify(responseBody, null, 2);
  }
}

/**
 * Возвращает выбранный пользователем сценарий ответа в правой колонке
 */
function getSelectedProviderMode() {
  const checkedRadio = document.querySelector('input[name="providerMode"]:checked');
  return checkedRadio ? checkedRadio.value : 'SUCCESS';
}

/**
 * Эмуляция обработки платежа на стороне внешнего Провайдера (банка)
 */
export async function sendToProvider({ traceId, orderId, amount, currency, cardPan }) {
  const mode = getSelectedProviderMode();
  const providerTxId = `bnk_${Math.random().toString(36).substring(2, 10)}`;

  writeLog({
    service: 'PROVIDER',
    level: 'INFO',
    traceId,
    message: `Received authorization request from Gateway (Scenario: ${mode})`,
    meta: { order_id: orderId, card: cardPan }
  });

  // Небольшая реалистичная задержка ответа банка (400 мс)
  await delay(400);

  // 1. Успешный синхронный платеж (200 OK)
  if (mode === 'SUCCESS') {
    const responseBody = {
      status: 'approved',
      http_code: 200,
      provider_tx_id: providerTxId,
      order_id: orderId,
      amount,
      currency,
      auth_code: 'A94821'
    };

    renderProviderResponse(200, responseBody);
    writeLog({
      service: 'PROVIDER',
      level: 'OK',
      traceId,
      message: 'Authorization approved (200 OK). Returning response to Gateway.',
      meta: { provider_tx_id: providerTxId }
    });

    return { httpCode: 200, providerTxId };
  }

  // 2. Недостаточно средств (402 Declined)
  if (mode === 'INSUFFICIENT_FUNDS') {
    const responseBody = {
      status: 'declined',
      http_code: 402,
      error_code: 'INSUFFICIENT_FUNDS',
      message: 'Do not honor: insufficient funds on card balance',
      provider_tx_id: providerTxId,
      order_id: orderId
    };

    renderProviderResponse(402, responseBody);
    writeLog({
      service: 'PROVIDER',
      level: 'ERROR',
      traceId,
      message: 'Declined by issuer bank: INSUFFICIENT_FUNDS (402)',
      meta: { provider_tx_id: providerTxId }
    });

    return {
      httpCode: 402,
      errorCode: 'INSUFFICIENT_FUNDS',
      message: 'Insufficient funds on card'
    };
  }

  // 3. Ошибка 3-D Secure (403 Declined)
  if (mode === '3DS_FAILED') {
    const responseBody = {
      status: 'declined',
      http_code: 403,
      error_code: '3DS_AUTH_FAILED',
      message: '3-D Secure verification failed or canceled by cardholder',
      provider_tx_id: providerTxId,
      order_id: orderId
    };

    renderProviderResponse(403, responseBody);
    writeLog({
      service: 'PROVIDER',
      level: 'ERROR',
      traceId,
      message: '3-D Secure authentication failed (403)',
      meta: { provider_tx_id: providerTxId }
    });

    return {
      httpCode: 403,
      errorCode: '3DS_AUTH_FAILED',
      message: '3DS verification failed'
    };
  }

  // 4. Асинхронный платеж (202 Pending -> Webhook через 3 секунды)
  if (mode === 'ASYNC_WEBHOOK') {
    const responseBody = {
      status: 'pending',
      http_code: 202,
      message: 'Transaction queued for async processing. Final status will be sent via Webhook.',
      provider_tx_id: providerTxId,
      order_id: orderId
    };

    renderProviderResponse(202, responseBody);
    writeLog({
      service: 'PROVIDER',
      level: 'WARN',
      traceId,
      message: 'Returned 202 Accepted (PENDING). Scheduling async Webhook callback in 3.0s...',
      meta: { provider_tx_id: providerTxId }
    });

    // Запускаем фоновый таймер на 3 секунды для отправки Webhook обратно в Шлюз
    setTimeout(() => {
      const webhookPayload = {
        event: 'payment.succeeded',
        trace_id: traceId,
        order_id: orderId,
        provider_tx_id: providerTxId,
        status: 'APPROVED',
        timestamp: new Date().toISOString()
      };

      renderProviderResponse('200 (WEBHOOK SENT)', webhookPayload);
      writeLog({
        service: 'PROVIDER',
        level: 'INFO',
        traceId,
        message: 'Sending async POST Webhook callback to Gateway...',
        meta: { order_id: orderId, event: 'payment.succeeded' }
      });

      handleProviderWebhook(webhookPayload);
    }, 3000);

    return { httpCode: 202, providerTxId };
  }

  // 5. Таймаут на стороне провайдера (504 Gateway Timeout)
  await delay(800);
  const timeoutBody = {
    status: 'error',
    http_code: 504,
    error_code: 'UPSTREAM_TIMEOUT',
    message: 'Upstream bank host did not respond within timeout window'
  };

  renderProviderResponse(504, timeoutBody);
  writeLog({
    service: 'PROVIDER',
    level: 'ERROR',
    traceId,
    message: 'Connection timed out while waiting for upstream bank response (504)',
    meta: { order_id: orderId }
  });

  return {
    httpCode: 504,
    errorCode: 'UPSTREAM_TIMEOUT',
    message: 'Provider timeout'
  };
}
