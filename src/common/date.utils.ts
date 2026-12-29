// ============================================================================
// تواريخ محلية (توقيت السيرفر/القاهرة) بصيغة date-only
// السبب: toISOString بترجع تاريخ UTC، وفارق التوقيت بيخلي التاريخ يوم قبل
// بين 12 بالليل و2-3 الفجر. الدوال دي بترجع نفس الصيغة YYYY-MM-DD المحلية.
// ============================================================================

/** تاريخ محلي بصيغة YYYY-MM-DD */
export function localDateISO(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** شهر محلي بصيغة YYYY-MM */
export function localMonthKey(d: Date = new Date()): string {
  return localDateISO(d).slice(0, 7);
}
