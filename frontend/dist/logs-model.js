// 伺服器日誌的純邏輯（不碰 DOM，方便測試）。
// 嚴重程度由高到低；等級篩選在前端做，後端不提供篩選參數
export const LEVELS = ['error', 'warn', 'info', 'debug'];
// 畫面最多保留的筆數，與伺服器一致
export const MAX_LOGS = 1000;

// 一筆 Log：{ id, time（Unix 毫秒）, level, message }；格式不對的事件直接略過
export const isLog = log => Boolean(log)
  && Number.isInteger(log.id) && log.id >= 0
  && Number.isFinite(log.time)
  && LEVELS.includes(log.level)
  && typeof log.message === 'string';

// levels：要顯示的等級（Set）；query：搜尋文字，不分大小寫比對 message
export function matchesFilter(log, { levels, query = '' }) {
  if (!levels.has(log.level)) return false;
  const needle = query.trim().toLowerCase();
  return !needle || log.message.toLowerCase().includes(needle);
}

// 同一條連線裡 id 由小到大；跳號代表伺服器暫存滿了、中間有日誌被略過。回傳略過的筆數
export const skippedBetween = (previousId, id) => (previousId === null ? 0 : Math.max(0, id - previousId - 1));

const pad = (value, length = 2) => String(value).padStart(length, '0');
// 本機時間 2026-12-04 17:37:05.231（複製與下載用，固定格式不隨語言變動）
export function formatTime(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}
// 與後端主控台輸出相同的等級寫法：[Error]、[Warn]…
const levelTag = level => `[${level[0].toUpperCase()}${level.slice(1)}]`;
export const formatLine = log => `${formatTime(log.time)} ${levelTag(log.level)} ${log.message}`;

// 下載檔名：nhealth-logs-20261204-173705.txt
export function downloadName(now = Date.now()) {
  const [date, clock] = formatTime(now).split(' ');
  return `nhealth-logs-${date.replaceAll('-', '')}-${clock.slice(0, 8).replaceAll(':', '')}.txt`;
}

// 日誌 API 只接受本機連線；用區網 IP 開頁面一定會 403，所以只在本機網址顯示入口
export const isLoopbackHost = (hostname = globalThis.location?.hostname ?? '') =>
  hostname === 'localhost' || hostname === '[::1]' || hostname === '::1' || /^127(\.\d{1,3}){3}$/.test(hostname);
