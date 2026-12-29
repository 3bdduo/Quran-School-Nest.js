import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  buildSourceLine,
  displayTitle,
  HADEETHENC_SOURCE,
  QuranSourceKind,
  QuranSourceRecord,
} from "./quran-attribution";

// ============================================================================
// تكامل المحتوى القرآني مع QuranEnc (نص + ترجمات + تفسير) و HadeethEnc (حديث).
//
// قواعد ثابتة في الموديول ده:
//  • مفيش أي ملف نص قرآني أو ترجمة أو تفسير أو حديث مخزّن في الريبو — كل حاجة
//    بتتجاب من QuranEnc وقت الطلب، عشان المستخدم دايمًا يشوف آخر نسخة من المصدر.
//  • كل استجابة فيها سطر المصدر (buildSourceLine) جنب النص نفسه.
//  • الكاش في الذاكرة بيحتفظ برقم إصدار كل مصدر، وبيتعرض في /quran-content/status
//    عشان نتأكد إننا على آخر إصدار قبل أي نشر.
//  • الحديث مش بيتخزن ولا بيتجاب من API هنا — بنرجّع لينكات HadeethEnc الرسمية بس.
// ============================================================================

interface CacheEntry {
  data: unknown;
  version: string | null;
  fetchedAt: string;
  expiresAt: number;
}

// مصادر عربية بيخدمها QuranEnc فعليًا على مسارات الترجمة، لكن مش مذكورة في
// قائمة الترجمات ولا في قائمة التفاسير، فبنعرّفها هنا بنفس الاسم والإصدار
// اللي في إيميل IslamHouse (نسخة 1.0.1 للميسر و1.0.22 لليسير).
const CURATED_ARABIC_SOURCES: QuranSourceRecord[] = [
  {
    key: "arabic_moyassar",
    kind: "tafsir",
    apiFamily: "translation",
    title: "التفسير الميسر",
    language: "ar",
    direction: "rtl",
    version: "1.0.1",
    versionSource: "curated",
  },
  {
    key: "arabic_yaseer",
    kind: "tafsir",
    apiFamily: "translation",
    title: "التفسير اليسير",
    language: "ar",
    direction: "rtl",
    version: "1.0.22",
    versionSource: "curated",
  },
];

export const HADEETHENC_LINKS = {
  site: "https://hadeethenc.com/ar/home",
  downloads: "https://hadeethenc.com/ar/home#downloads",
  note:
    "الأحاديث مش مخزّنة في المشروع ولا في الريبو. بنستخدم لينكات HadeethEnc الرسمية عشان كل مستخدم يشوف آخر نسخة من المصدر، ومفيش ملفات بيانات في الريبو العام.",
  attribution: HADEETHENC_SOURCE,
};

@Injectable()
export class QuranContentService {
  private readonly logger = new Logger(QuranContentService.name);
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly config: ConfigService) {}

  private get baseUrl(): string {
    const configured = this.config.get<string>("quranEncBaseUrl") || "https://quranenc.com/api/v1";
    return configured.replace(/\/+$/, "");
  }

  private get ttlSeconds(): number {
    return this.config.get<number>("quranContentCacheTtlSeconds") || 21600;
  }

  // ── كل المصادر: الترجمات (من قائمة QuranEnc) + التفاسير (من قائمة التفاسير) ──
  async listSources(kind: QuranSourceKind | "all" = "all"): Promise<{
    count: number;
    sources: (QuranSourceRecord & { source: string })[];
  }> {
    const [translations, tafsirs] = await Promise.all([
      kind === "tafsir" ? Promise.resolve([] as QuranSourceRecord[]) : this.fetchTranslationSources(),
      kind === "translation" ? Promise.resolve([] as QuranSourceRecord[]) : this.fetchTafsirSources(),
    ]);

    const merged = [...translations, ...tafsirs];
    // المصادر العربية اللي مش في القوايم بتتضاف مرة واحدة بس
    for (const extra of CURATED_ARABIC_SOURCES) {
      if (kind !== "all" && extra.kind !== kind) continue;
      if (!merged.some((s) => s.key === extra.key)) merged.push(extra);
    }

    const sources = merged
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((s) => ({ ...s, title: displayTitle(s), source: buildSourceLine(s) }));

    return { count: sources.length, sources };
  }

  private async fetchTranslationSources(): Promise<QuranSourceRecord[]> {
    const payload = await this.fetchJson<{ translations: any[] }>("/translations/list", "translations");
    const list = payload?.translations ?? [];
    return list.map((t) => ({
      key: String(t.key),
      kind: "translation" as QuranSourceKind,
      apiFamily: "translation" as const,
      title: String(t.title || t.key),
      language: String(t.language_iso_code || ""),
      direction: t.direction === "ltr" ? "ltr" : "rtl",
      version: t.version ? String(t.version) : null,
      versionSource: "api" as const,
    }));
  }

  private async fetchTafsirSources(): Promise<QuranSourceRecord[]> {
    const payload = await this.fetchJson<{ tafsirs: any[] }>("/tafsirs/list", "tafsirs");
    const list = payload?.tafsirs ?? [];
    return list.map((t) => ({
      key: String(t.key),
      kind: "tafsir" as QuranSourceKind,
      apiFamily: "tafsir" as const,
      title: String(t.title || t.key),
      language: String(t.language_iso_code || ""),
      direction: t.direction === "ltr" ? "ltr" : "rtl",
      version: t.version ? String(t.version) : null,
      versionSource: "api" as const,
    }));
  }

  async getSource(key: string): Promise<QuranSourceRecord & { source: string }> {
    const clean = String(key || "").trim();
    if (!clean) throw new BadRequestException("مفتاح المصدر مطلوب");
    const { sources } = await this.listSources("all");
    const found = sources.find((s) => s.key === clean);
    if (!found) {
      throw new NotFoundException(`مصدر غير معروف: ${clean}`);
    }
    return found;
  }

  async getSura(key: string, suraRaw: string | number): Promise<{
    source: QuranSourceRecord & { source: string };
    sura: number;
    count: number;
    ayas: Record<string, unknown>[];
  }> {
    const sura = this.parseSura(suraRaw);
    const source = await this.getSource(key);
    const family = source.apiFamily === "tafsir" ? "tafsir" : "translation";
    const path = `/${family}/sura/${source.key}/${sura}`;
    const payload = await this.fetchJson<{ result: any[] }>(path, `sura:${source.key}:${sura}`, source.version);
    const items = Array.isArray(payload?.result) ? payload.result : [];
    if (!items.length) {
      throw new NotFoundException(`مفيش نص للسورة ${sura} في المصدر ${source.key}`);
    }
    return {
      source,
      sura,
      count: items.length,
      ayas: items.map((item) => this.toAya(item, source)),
    };
  }

  async getAya(key: string, suraRaw: string | number, ayaRaw: string | number): Promise<{
    source: QuranSourceRecord & { source: string };
    aya: Record<string, unknown>;
  }> {
    const sura = this.parseSura(suraRaw);
    const aya = this.parseAya(ayaRaw);
    const source = await this.getSource(key);
    const family = source.apiFamily === "tafsir" ? "tafsir" : "translation";
    const path = `/${family}/aya/${source.key}/${sura}/${aya}`;
    const payload = await this.fetchJson<{ result: any }>(path, `aya:${source.key}:${sura}:${aya}`, source.version);
    const item = payload?.result;
    if (!item || Array.isArray(item)) {
      throw new NotFoundException(`مفيش نص للآية ${sura}:${aya} في المصدر ${source.key}`);
    }
    return { source, aya: this.toAya(item, source) };
  }

  hadithSources() {
    return {
      attribution: HADEETHENC_SOURCE,
      ...HADEETHENC_LINKS,
    };
  }

  status() {
    const entries = [...this.cache.entries()].map(([key, entry]) => ({
      cacheKey: key,
      version: entry.version,
      fetchedAt: entry.fetchedAt,
      expiresAt: new Date(entry.expiresAt).toISOString(),
      fresh: entry.expiresAt > Date.now(),
    }));
    return {
      baseUrl: this.baseUrl,
      ttlSeconds: this.ttlSeconds,
      cached: entries,
      note: "رقم الإصدار هنا هو آخر إصدار مقروء من QuranEnc — راجعه قبل أي نشر جديد.",
    };
  }

  // ── أدوات داخلية ────────────────────────────────────────────────────────────

  private toAya(item: any, source: QuranSourceRecord): Record<string, unknown> {
    const shared = { source: buildSourceLine(source), source_key: source.key };
    if (source.apiFamily === "tafsir") {
      return {
        id: item.id ?? null,
        sura: Number(item.sura),
        from_aya: Number(item.from_aya),
        to_aya: Number(item.to_aya),
        type: item.type ?? null,
        text: item.text ?? "",
        ...shared,
      };
    }
    return {
      id: item.id ?? null,
      sura: Number(item.sura),
      aya: Number(item.aya),
      arabic_text: item.arabic_text ?? "",
      translation: item.translation ?? "",
      footnotes: item.footnotes ?? null,
      ...shared,
    };
  }

  private parseSura(value: string | number): number {
    const sura = Number(value);
    if (!Number.isInteger(sura) || sura < 1 || sura > 114) {
      throw new BadRequestException("رقم السورة لازم يكون بين 1 و114");
    }
    return sura;
  }

  private parseAya(value: string | number): number {
    const aya = Number(value);
    if (!Number.isInteger(aya) || aya < 1 || aya > 300) {
      throw new BadRequestException("رقم الآية غير صالح");
    }
    return aya;
  }

  private async fetchJson<T>(path: string, cacheKey: string, knownVersion: string | null = null): Promise<T> {
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }

    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        throw new BadGatewayException(`خدمة QuranEnc ردّت بحالة ${res.status}`);
      }
      const data = (await res.json()) as T;
      const version = this.extractVersion(data) ?? knownVersion;
      const now = Date.now();
      this.cache.set(cacheKey, {
        data,
        version,
        fetchedAt: new Date(now).toISOString(),
        expiresAt: now + this.ttlSeconds * 1000,
      });
      return data;
    } catch (err) {
      if (err instanceof BadGatewayException) throw err;
      this.logger.warn(`QuranEnc request failed (${url}): ${(err as Error)?.message}`);
      throw new BadGatewayException("تعذّر الوصول لخدمة QuranEnc دلوقتي — جرّب تاني بعد شوية");
    } finally {
      clearTimeout(timeout);
    }
  }

  private extractVersion(data: unknown): string | null {
    if (!data || typeof data !== "object") return null;
    const anyData = data as any;
    const first = anyData.translations?.[0] ?? anyData.tafsirs?.[0];
    return first?.version ? String(first.version) : null;
  }
}
