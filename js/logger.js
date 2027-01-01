// Хранилище всех записей логов в памяти
const logEntries = [];

const logStreamEl = document.getElementById('logStream');
const filterInputEl = document.getElementById('logFilterInput');
const activeTraceBadgeEl = document.getElementById('activeTraceBadge');

/**
 * Добавляет структурированную запись в Live Log Explorer
 * @param {Object} params
 * @param {'MERCHANT'|'GATEWAY'|'PROVIDER'} params.service - Узел системы
 * @param {'INFO'|'OK'|'WARN'|'ERROR'} params.level - Уровень важности
 * @param {string} params.traceId - Сквозной X-Trace-Id
 * @param {string} params.message - Текст события
 * @param {Object} [params.meta] - Дополнительные поля (HTTP код, order_id и т.д.)
 */
export function writeLog({ service, level = 'INFO', traceId, message, meta = null }) {
  const now = new Date();
  const timestamp = now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');

  const entry = {
    timestamp,
    service,
    level,
    traceId,
    message,
    meta
  };

  logEntries.push(entry);

  if (traceId && activeTraceBadgeEl) {
    activeTraceBadgeEl.textContent = `Trace: ${traceId}`;
  }

  renderLogs();
}

/**
 * Отрисовывает ленту логов с учетом активного фильтра по X-Trace-Id
 */
export function renderLogs() {
  if (!logStreamEl) return;

  const filterValue = (filterInputEl?.value || '').trim().toLowerCase();

  const filtered = filterValue
    ? logEntries.filter((item) => item.traceId.toLowerCase().includes(filterValue))
    : logEntries;

  if (filtered.length === 0) {
    logStreamEl.innerHTML = `<div class="log-empty">No logs found matching "${filterValue}"</div>`;
    return;
  }

  logStreamEl.innerHTML = filtered
    .map((entry) => {
      const metaText = entry.meta ? ` | ${JSON.stringify(entry.meta)}` : '';
      return `
        <div class="log-entry level-${entry.level}">
          <div class="log-meta">
            <span>[${entry.timestamp}] <strong class="log-service">${entry.service}</strong> [${entry.level}]</span>
            <span class="log-trace-link" data-trace="${entry.traceId}" title="Click to filter by this trace">${entry.traceId}</span>
          </div>
          <div class="log-msg">${entry.message}${metaText}</div>
        </div>
      `;
    })
    .join('');

  // Автопрокрутка вниз к свежим логам
  logStreamEl.scrollTop = logStreamEl.scrollHeight;
}

/**
 * Устанавливает фильтр по конкретному X-Trace-Id (вызывается при клике на строку в таблице или тег в логе)
 */
export function filterByTraceId(traceId) {
  if (!filterInputEl) return;
  filterInputEl.value = traceId;
  renderLogs();
}

/**
 * Полная очистка логов (для кнопки Reset All)
 */
export function clearLogs() {
  logEntries.length = 0;
  if (filterInputEl) filterInputEl.value = '';
  if (activeTraceBadgeEl) activeTraceBadgeEl.textContent = 'Trace: none';
  if (logStreamEl) {
    logStreamEl.innerHTML = `<div class="log-empty">Logs cleared. Waiting for incoming traffic...</div>`;
  }
}
