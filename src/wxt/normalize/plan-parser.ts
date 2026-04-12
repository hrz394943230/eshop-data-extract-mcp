const STATUS_SUFFIXES = [
  '频繁撞线预警', '数据稳定期', '预算撞线', '效果波动期',
  '学习期', '出价探索中', '审核中', '已删除',
];

export function cleanPlanName(name: string): string {
  let cleaned = name;
  for (const suffix of STATUS_SUFFIXES) {
    cleaned = cleaned.replace(suffix, '').trim();
  }
  return cleaned;
}

export function parsePlanName(name: string): {
  product: string;
  plan: string;
  group: string;
} {
  const planMatch = name.match(/计划[：:]\s*(.+?)(?:\s+计划组|$)/);
  const groupMatch = name.match(/计划组[：:]\s*(.+?)$/);
  return {
    product: planMatch?.[1] || name,
    plan: planMatch?.[1]
      ? `${planMatch[1]}${groupMatch?.[1] ? '_' + groupMatch[1] : ''}`
      : name,
    group: groupMatch?.[1] || '',
  };
}
