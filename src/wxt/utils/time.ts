/**
 * 生成 "YYYY-MM-DD HH:mm:ss" 格式的墙钟时间字符串（服务器本地时区）。
 * 所有 meta.fetchedAt 相关字段统一通过此函数生成，避免格式漂移。
 */
export function formatTimestamp(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/**
 * 取本地时区的今天日期（YYYY-MM-DD）。
 */
export function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
