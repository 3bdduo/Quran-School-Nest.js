// ============================================================================
// قواعد كتابة المصدر — متطابقة حرفيًا مع شروط IslamHouse / QuranEnc
// (إيميل admin@islamhouse.com بتاريخ 29 ديسمبر 2026):
//  • النص زي ما هو من غير أي تغيير.
//  • المصدر مكتوب مكان ما النص بيظهر.
//  • مع كل ترجمة ومع «اليسير»: الاسم + رقم الإصدار + "Source: QuranEnc.com".
//  • تفسير السعدي: يُنسب لمؤلفه.  • الميسر: يُنسب لناشره مجمع الملك فهد.
//  • مع كل حديث: "Source: HadeethEnc.com".
// ============================================================================

export const QURANENC_SOURCE = "Source: QuranEnc.com";
export const HADEETHENC_SOURCE = "Source: HadeethEnc.com";

export type QuranSourceKind = "translation" | "tafsir";

export interface QuranSourceRecord {
  key: string;
  kind: QuranSourceKind;
  // مسار QuranEnc اللي بيخدم المصدر ده: بعض التفاسير العربية بتتخدم على مسار
  // الترجمات (/translation/...) مش على مسار التفاسير (/tafsir/...).
  apiFamily: "translation" | "tafsir";
  title: string;
  language: string;
  direction: "rtl" | "ltr";
  version: string | null;
  // إصدار الاسم/النسخة: "api" يعني مقروء من قائمة QuranEnc نفسها،
  // و"curated" يعني مكتوب عندنا لأن QuranEnc بيخدم المفتاح ده من غير ما يذكره في قوايمه.
  versionSource: "api" | "curated";
}

// أسماء عربية للمصادر اللي QuranEnc بيرجّع اسمها بالإنجليزي، عشان الموقع عربي.
const TITLE_OVERRIDES: Record<string, string> = {
  arabic_saadi: "تفسير السعدي",
};

/** الاسم اللي بيتعرض للمستخدم (عربي لو عندنا اسم عربي للمصدر). */
export function displayTitle(record: Pick<QuranSourceRecord, "key" | "title">): string {
  return TITLE_OVERRIDES[record.key] ?? record.title;
}

// المصادر اللي ليها نسبة خاصة (مؤلف أو ناشر) بدل الاسم + الإصدار.
const SPECIAL_CREDITS: Record<string, { label: string; name: string }> = {
  arabic_saadi: { label: "المؤلف", name: "عبد الرحمن بن ناصر السعدي" },
  arabic_moyassar: { label: "الناشر", name: "مجمع الملك فهد لطباعة المصحف الشريف" },
};

/** سطر المصدر اللي بيتكتب تحت/جنب النص بالظبط زي ما الشروط بتطلب. */
export function buildSourceLine(record: Pick<QuranSourceRecord, "key" | "title" | "version">): string {
  const credit =
    SPECIAL_CREDITS[record.key] ?? (record.key.endsWith("_saadi") ? SPECIAL_CREDITS.arabic_saadi : undefined);

  const title = displayTitle(record);

  if (credit) {
    return `${title} — ${credit.label}: ${credit.name} — ${QURANENC_SOURCE}`;
  }

  const version = record.version ? ` — version ${record.version}` : "";
  return `${title}${version} — ${QURANENC_SOURCE}`;
}
