// 伺服器日誌頁：以 SSE（/api/logs/stream）即時顯示。
// message 是外來字串，一律用 textContent 放進畫面，不經過 innerHTML。
import { icon, toast, escape, showError } from './ui.js';
import { api, logStreamUrl } from './api.js';
import { toApiError } from './errors.js';
import { t, pageTitle, locale } from './i18n.js';
import { LEVELS, MAX_LOGS, isLog, matchesFilter, skippedBetween, formatTime, formatLine, downloadName } from './logs-model.js';

// 距離底部多少 px 內算「停在最底部」：這時新日誌進來才自動捲動
const NEAR_BOTTOM = 32;

export async function initLogs() {
  document.title = pageTitle(t('logs.title'));
  const main = document.querySelector('main');
  main.innerHTML = `<div class="logs-heading"><div><h1>${t('logs.title')}</h1><p class="logs-lead">${t('logs.lead', { max: MAX_LOGS })}</p></div>`
    + `<p class="logs-status" id="logs-status" role="status"><span class="status-dot" aria-hidden="true"></span><span></span></p></div>`
    + `<div class="logs-toolbar"><div class="log-levels" role="group" aria-label="${t('logs.levels')}">`
    + LEVELS.map(level => `<button type="button" class="log-level-toggle" data-level="${level}" aria-pressed="true"><span class="level-dot" aria-hidden="true"></span>${t(`logs.level.${level}`)}<span class="level-count" data-count="${level}">0</span></button>`).join('')
    + `</div><label class="log-search">${icon('search')}<span class="sr-only">${t('logs.search')}</span><input type="search" id="log-search" placeholder="${t('logs.searchPlaceholder')}" autocomplete="off" spellcheck="false"></label>`
    + `<div class="logs-actions"><button type="button" class="quiet-button" id="log-follow" aria-pressed="true">${icon('arrowDown')}${t('logs.follow')}</button>`
    + `<button type="button" class="quiet-button" id="log-copy">${icon('copy')}${t('logs.copy')}</button>`
    + `<button type="button" class="quiet-button" id="log-download">${icon('download')}${t('logs.download')}</button></div></div>`
    + `<p class="logs-count" id="logs-count" aria-live="polite"></p>`
    + `<div class="log-viewport" id="log-viewport" tabindex="0" aria-label="${t('logs.listLabel')}"><ol class="log-list" id="log-list"></ol><p class="log-empty" id="log-empty"></p></div>`;

  const $ = selector => main.querySelector(selector);
  const status = $('#logs-status'), list = $('#log-list'), viewport = $('#log-viewport'), empty = $('#log-empty'), countText = $('#logs-count'), followButton = $('#log-follow');
  const clock = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', fractionalSecondDigits: 3 });

  // entries：畫面上的列，依序排列；{ log, node } 是一筆日誌，{ skipped, node } 是「中間有日誌被略過」的提示
  let entries = [], total = 0, pending = [], frame = 0, lastId = null, follow = true;
  const counts = Object.fromEntries(LEVELS.map(level => [level, 0]));
  const filter = { levels: new Set(LEVELS), query: '' };

  const setStatus = state => { status.dataset.state = state; status.lastElementChild.textContent = t(`logs.status.${state}`); };
  const scrollToEnd = () => { viewport.scrollTop = viewport.scrollHeight; };
  const setFollow = value => { follow = value; followButton.setAttribute('aria-pressed', String(value)); if (value) scrollToEnd(); };
  const visibleLogs = () => entries.filter(entry => entry.log && !entry.node.hidden).map(entry => entry.log);

  function logRow(log) {
    const row = document.createElement('li'), time = document.createElement('time'), level = document.createElement('span'), message = document.createElement('span');
    const date = new Date(log.time);
    row.className = 'log-row'; row.dataset.level = log.level;
    time.dateTime = date.toISOString(); time.title = formatTime(log.time); time.textContent = clock.format(date);
    level.className = 'log-level'; level.textContent = t(`logs.level.${log.level}`);
    message.className = 'log-message'; message.textContent = log.message;
    row.append(time, level, message);
    row.hidden = !matchesFilter(log, filter);
    return row;
  }
  function gapRow(skipped) {
    const row = document.createElement('li');
    row.className = 'log-gap'; row.textContent = t('logs.skipped', { count: skipped });
    return row;
  }
  function updateCounts() {
    const shown = visibleLogs().length;
    countText.textContent = total ? t('logs.count', { shown, total }) : '';
    LEVELS.forEach(level => { main.querySelector(`[data-count="${level}"]`).textContent = counts[level]; });
    empty.textContent = total === 0 ? t('logs.empty') : shown === 0 ? t('logs.noMatch') : '';
    empty.hidden = !empty.textContent;
  }
  function clear() {
    entries = []; total = 0; pending = []; lastId = null;
    LEVELS.forEach(level => { counts[level] = 0; });
    list.replaceChildren(); updateCounts();
  }
  // 一次把累積的日誌畫上去（開頁時快照最多 1000 筆，不要一筆一筆排版）
  function flush() {
    frame = 0;
    const fragment = document.createDocumentFragment();
    for (const { log, skipped } of pending) {
      if (skipped) { const node = gapRow(skipped); entries.push({ skipped, node }); fragment.append(node); }
      const node = logRow(log); entries.push({ log, node }); fragment.append(node);
      total++; counts[log.level]++;
    }
    pending = [];
    list.append(fragment);
    // 最多保留 MAX_LOGS 筆，與伺服器一致；移除最舊的節點，避免頁面開久了變慢
    while (total > MAX_LOGS) {
      const oldest = entries.shift(); oldest.node.remove();
      if (oldest.log) { total--; counts[oldest.log.level]--; }
    }
    updateCounts();
    if (follow) scrollToEnd();
  }
  function receive(log) {
    const skipped = skippedBetween(lastId, log.id); lastId = log.id;
    pending.push({ log, skipped });
    if (pending.length > MAX_LOGS) pending.splice(0, pending.length - MAX_LOGS); // 分頁在背景時不會重繪，先別讓佇列無限長
    frame ||= requestAnimationFrame(flush);
  }
  function applyFilter() {
    for (const entry of entries) if (entry.log) entry.node.hidden = !matchesFilter(entry.log, filter);
    updateCounts();
    if (follow) scrollToEnd();
  }

  // 等級篩選、搜尋都在前端做，不用重新連線
  main.querySelector('.log-levels').addEventListener('click', event => {
    const button = event.target.closest('[data-level]'); if (!button) return;
    const level = button.dataset.level, on = !filter.levels.has(level);
    if (on) filter.levels.add(level); else filter.levels.delete(level);
    button.setAttribute('aria-pressed', String(on)); applyFilter();
  });
  $('#log-search').addEventListener('input', event => { filter.query = event.target.value; applyFilter(); });
  // 使用者往上捲去看舊日誌就停止自動捲動；捲回最底部再恢復
  viewport.addEventListener('scroll', () => { follow = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < NEAR_BOTTOM; followButton.setAttribute('aria-pressed', String(follow)); });
  followButton.addEventListener('click', () => setFollow(!follow));
  $('#log-copy').addEventListener('click', async () => {
    const logs = visibleLogs(); if (!logs.length) { toast(t('logs.nothing')); return; }
    try { await navigator.clipboard.writeText(logs.map(formatLine).join('\n')); toast(t('logs.copied', { count: logs.length })); }
    catch { toast(t('logs.copyFailed')); }
  });
  $('#log-download').addEventListener('click', () => {
    const logs = visibleLogs(); if (!logs.length) { toast(t('logs.nothing')); return; }
    const url = URL.createObjectURL(new Blob([`${logs.map(formatLine).join('\n')}\n`], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: downloadName() });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // SSE 被拒絕（例如 403）時 EventSource 拿不到狀態碼，改打一次 GET /api/logs 讀錯誤代碼
  async function explainFailure() {
    try { await api.logs(); }
    catch (raw) {
      const error = toApiError(raw);
      if (error.status === 403) { showLocalOnly(); return; }
      showError(main, error); return;
    }
    status.insertAdjacentHTML('afterend', `<p class="logs-alert" role="alert">${t('logs.streamFailed')} <button type="button" class="link-button" data-ui="reload">${t('common.reload')}</button></p>`);
  }
  function showLocalOnly() {
    const url = `http://127.0.0.1${location.port ? `:${location.port}` : ''}/logs.html`;
    main.innerHTML = `<div class="empty-state" role="alert">${icon('terminal')}<h2>${t('logs.localOnlyTitle')}</h2><p>${t('logs.localOnly')}</p><p>${t('logs.localOnlyHint', { url: `<code>${escape(url)}</code>` })}</p><a class="primary-button" href="./">${t('common.backHome')}</a></div>`;
  }

  setStatus('connecting'); updateCounts();
  const source = new EventSource(logStreamUrl());
  // 每次（重新）連上，伺服器都會從快照重送；伺服器若是重開的，id 也從 0 重來，所以先清空
  source.onopen = () => { clear(); setStatus('live'); };
  source.onmessage = event => {
    let log; try { log = JSON.parse(event.data); } catch { return; }
    if (isLog(log)) receive(log);
  };
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) { setStatus('closed'); explainFailure(); }
    else setStatus('reconnecting'); // 瀏覽器會自己重連
  };
  addEventListener('pagehide', () => source.close());
}
