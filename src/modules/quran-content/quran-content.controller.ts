import { Controller, Get, Param, Query } from "@nestjs/common";
import { Public } from "../../common/decorators/public.decorator";
import { QuranContentService } from "./quran-content.service";

// كل مسارات المحتوى القرآني عامة (بدون توكن) — الموقع بيعرضها للزوار.
@Controller("quran-content")
export class QuranContentController {
  constructor(private readonly service: QuranContentService) {}

  // قائمة المصادر: ترجمات + تفسير، وكل واحد بسطر مصدره.
  @Public()
  @Get("sources")
  listSources(@Query("kind") kind?: string) {
    const normalized = kind === "translation" || kind === "tafsir" ? kind : "all";
    return this.service.listSources(normalized);
  }

  // سورة كاملة من مصدر معيّن، وكل آية معاها سطر المصدر.
  @Public()
  @Get("sources/:key/sura/:sura")
  getSura(@Param("key") key: string, @Param("sura") sura: string) {
    return this.service.getSura(key, sura);
  }

  // آية واحدة من مصدر معيّن.
  @Public()
  @Get("sources/:key/aya/:sura/:aya")
  getAya(@Param("key") key: string, @Param("sura") sura: string, @Param("aya") aya: string) {
    return this.service.getAya(key, sura, aya);
  }

  // الحديث: لينكات HadeethEnc الرسمية فقط — مفيش أي بيانات حديث مخزّنة.
  @Public()
  @Get("hadith-sources")
  hadithSources() {
    return this.service.hadithSources();
  }

  // حالة الكاش وإصدار كل مصدر (للتحقق من «آخر نسخة قبل النشر»).
  @Public()
  @Get("status")
  status() {
    return this.service.status();
  }
}
