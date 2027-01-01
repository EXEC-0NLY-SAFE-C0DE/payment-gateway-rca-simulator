import { generateOrderId } from './crypto.js';
import { buildMerchantRequest } from './merchant.js';
import { processGatewayPayment, clearLedger } from './gateway.js';
import { renderLogs, filterByTraceId, clearLogs } from './logger.js';

// Инициализация приложения после загрузки DOM
document.addEventListener('DOMContentLoaded', async () => {
  const btnPay = document.getElementById('btnPay');
  const btnRetryDuplicate = document.getElementById('btnRetryDuplicate');
  const btnNewOrder = document.getElementById('btnNewOrder');
  const btnResetAll = document.getElementById('btnResetAll');
  const btnClearFilter = document.getElementById('btnClearFilter');
  const logFilterInput = document.getElementById('logFilterInput');
  const txTableBody = document.getElementById('txTableBody');
  const logStream = document.getElementById('logStream');

  // Поля формы Мерчанта для живого обновления превью запроса
  const merchantInputs = ['cardNumber', 'cardExpiry', 'orderId', 'orderAmount', 'tamperSignature'];
  merchantInputs.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', () => buildMerchantRequest({ silent: true }));
      el.addEventListener('change', () => buildMerchantRequest({ silent: true }));
    }
  });

  // Кнопки быстрого выбора тестовых карт (Visa / Mastercard)
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('cardNumber').value = btn.dataset.pan;
      buildMerchantRequest({ silent: true });
    });
  });

  // Переключение визуальной подсветки выбранного сценария в правой колонке Провайдера
  document.querySelectorAll('input[name="providerMode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      document.querySelectorAll('.scenario-item').forEach((item) => item.classList.remove('active'));
      radio.closest('.scenario-item')?.classList.add('active');
    });
  });

  // Кнопка генерации нового Order ID
  btnNewOrder?.addEventListener('click', () => {
    document.getElementById('orderId').value = generateOrderId();
    buildMerchantRequest({ silent: true });
  });

  // Главная кнопка: "Pay Now" (создает платеж и автоматически обновляет Order ID для следующего)
  btnPay?.addEventListener('click', async () => {
    btnPay.disabled = true;
    try {
      const requestPacket = await buildMerchantRequest({ silent: false });
      await processGatewayPayment(requestPacket);
    } finally {
      btnPay.disabled = false;
    }
  });

  // Кнопка теста идемпотентности: отправляет запрос повторно с ТЕМ ЖЕ Order ID (ожидаем 409 Conflict)
  btnRetryDuplicate?.addEventListener('click', async () => {
    btnRetryDuplicate.disabled = true;
    try {
      const requestPacket = await buildMerchantRequest({ silent: false });
      await processGatewayPayment(requestPacket);
    } finally {
      btnRetryDuplicate.disabled = false;
    }
  });

  // Клик по строке в таблице транзакций -> фильтрация логов по X-Trace-Id
  txTableBody?.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-trace]');
    if (row) {
      filterByTraceId(row.dataset.trace);
    }
  });

  // Клик по синему X-Trace-Id прямо внутри лога -> фильтрация логов по этому трассу
  logStream?.addEventListener('click', (event) => {
    const traceLink = event.target.closest('.log-trace-link');
    if (traceLink) {
      filterByTraceId(traceLink.dataset.trace);
    }
  });

  // Живой поиск в поле фильтра логов
  logFilterInput?.addEventListener('input', () => renderLogs());

  // Кнопка очистки фильтра логов
  btnClearFilter?.addEventListener('click', () => {
    if (logFilterInput) logFilterInput.value = '';
    renderLogs();
  });

  // Кнопка полной очистки стенда (Reset All)
  btnResetAll?.addEventListener('click', () => {
    clearLedger();
    clearLogs();
    document.getElementById('orderId').value = generateOrderId();
    document.getElementById('tamperSignature').checked = false;
    document.getElementById('providerHttpTag').textContent = 'IDLE';
    document.getElementById('providerResponsePreview').textContent = JSON.stringify(
      { info: 'Waiting for gateway request...' },
      null,
      2
    );
    buildMerchantRequest({ silent: true });
  });

  // Первичная отрисовка превью запроса при загрузке страницы
  await buildMerchantRequest({ silent: true });
});
