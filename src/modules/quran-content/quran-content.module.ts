import { Module } from "@nestjs/common";
import { QuranContentController } from "./quran-content.controller";
import { QuranContentService } from "./quran-content.service";

@Module({
  controllers: [QuranContentController],
  providers: [QuranContentService],
})
export class QuranContentModule {}
