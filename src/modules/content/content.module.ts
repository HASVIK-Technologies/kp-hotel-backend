import { Module } from "@nestjs/common";
import { AdminContentController } from "./admin-content.controller";
import { ContentController } from "./content.controller";
import { GalleryRepository, HallsRepository, MediaRepository, OffersRepository } from "./content.repository";
import { ContentService } from "./content.service";
import { MediaService } from "./media.service";

@Module({
  controllers: [ContentController, AdminContentController],
  providers: [GalleryRepository, HallsRepository, OffersRepository, MediaRepository, MediaService, ContentService],
  exports: [ContentService],
})
export class ContentModule {}
