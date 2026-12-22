import { Module } from "@nestjs/common";
import { AdminEnquiriesController, EnquiriesController } from "./enquiries.controller";
import { EnquiriesRepository } from "./enquiries.repository";
import { EnquiriesService } from "./enquiries.service";

@Module({
  controllers: [EnquiriesController, AdminEnquiriesController],
  providers: [EnquiriesRepository, EnquiriesService],
  exports: [EnquiriesService],
})
export class EnquiriesModule {}
