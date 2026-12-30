import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import type { SessionUser } from "../../common/types/session-user";
import { StaffGuard } from "../auth/guards/staff.guard";
import { AuditService } from "../audit/audit.service";
import { ContentService } from "./content.service";
import { CreateGalleryDto, CreateHallDto, CreateOfferDto, ReorderDto, UpdateGalleryDto, UpdateHallDto, UpdateOfferDto, UploadMediaDto } from "./dto/content.dto";
import { MediaService } from "./media.service";

const uuid = new ParseUUIDPipe({ version: undefined });

/** Staff console: pictures, banquet halls and offers shown on the public website. Changes reach it within ~1 minute. */
@ApiTags("Admin · Website content")
@ApiCookieAuth()
@UseGuards(StaffGuard)
@Controller("admin")
export class AdminContentController {
  constructor(
    private readonly content: ContentService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  @Get("content")
  @ApiOperation({ summary: "Everything editable, including hidden items, plus the promo codes that work at checkout." })
  list() {
    return this.content.adminList();
  }

  @Post("media")
  @HttpCode(200)
  @RequirePermission("content:edit")
  @ApiOperation({ summary: "Upload a JPG/PNG/WebP (base64, max 3 MB). Returns the `ref` to store on a gallery item, hall or offer." })
  async upload(@Body() body: UploadMediaDto, @CurrentUser() user: SessionUser) {
    const r = await this.media.upload(body, user.email);
    await this.audit.record(user.email, "media.upload", r.ref, { name: body.filename, bytes: r.sizeBytes });
    return r;
  }

  /* gallery */
  @Post("content/gallery")
  @RequirePermission("content:edit")
  async createGallery(@Body() body: CreateGalleryDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.createGallery(body);
    await this.audit.record(user.email, "gallery.create", item.id, { title: item.title });
    return { item };
  }
  @Post("content/gallery/reorder")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async reorderGallery(@Body() body: ReorderDto, @CurrentUser() user: SessionUser) {
    await this.content.reorderGallery(body.ids);
    await this.audit.record(user.email, "gallery.reorder", "gallery");
    return { ok: true };
  }
  @Patch("content/gallery/:id")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async updateGallery(@Param("id", uuid) id: string, @Body() body: UpdateGalleryDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.updateGallery(id, body);
    await this.audit.record(user.email, "gallery.update", id, body as Record<string, unknown>);
    return { item };
  }
  @Delete("content/gallery/:id")
  @RequirePermission("content:edit")
  async removeGallery(@Param("id", uuid) id: string, @CurrentUser() user: SessionUser) {
    const item = await this.content.removeGallery(id);
    await this.audit.record(user.email, "gallery.delete", id, { title: item.title });
    return { ok: true };
  }

  /* halls */
  @Post("content/halls")
  @RequirePermission("content:edit")
  async createHall(@Body() body: CreateHallDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.createHall(body);
    await this.audit.record(user.email, "hall.create", item.slug, { name: item.name, capacity: item.capacity });
    return { item };
  }
  @Post("content/halls/reorder")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async reorderHalls(@Body() body: ReorderDto, @CurrentUser() user: SessionUser) {
    await this.content.reorderHalls(body.ids);
    await this.audit.record(user.email, "hall.reorder", "halls");
    return { ok: true };
  }
  @Patch("content/halls/:id")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async updateHall(@Param("id", uuid) id: string, @Body() body: UpdateHallDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.updateHall(id, body);
    await this.audit.record(user.email, "hall.update", item.slug, body as Record<string, unknown>);
    return { item };
  }
  @Delete("content/halls/:id")
  @RequirePermission("content:edit")
  async removeHall(@Param("id", uuid) id: string, @CurrentUser() user: SessionUser) {
    const item = await this.content.removeHall(id);
    await this.audit.record(user.email, "hall.delete", item.slug, { name: item.name });
    return { ok: true };
  }

  /* offers */
  @Post("content/offers")
  @RequirePermission("content:edit")
  async createOffer(@Body() body: CreateOfferDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.createOffer(body);
    await this.audit.record(user.email, "offer.create", item.slug, { title: item.title, code: item.promoCode });
    return { item };
  }
  @Post("content/offers/reorder")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async reorderOffers(@Body() body: ReorderDto, @CurrentUser() user: SessionUser) {
    await this.content.reorderOffers(body.ids);
    await this.audit.record(user.email, "offer.reorder", "offers");
    return { ok: true };
  }
  @Patch("content/offers/:id")
  @HttpCode(200)
  @RequirePermission("content:edit")
  async updateOffer(@Param("id", uuid) id: string, @Body() body: UpdateOfferDto, @CurrentUser() user: SessionUser) {
    const item = await this.content.updateOffer(id, body);
    await this.audit.record(user.email, "offer.update", item.slug, body as Record<string, unknown>);
    return { item };
  }
  @Delete("content/offers/:id")
  @RequirePermission("content:edit")
  async removeOffer(@Param("id", uuid) id: string, @CurrentUser() user: SessionUser) {
    const item = await this.content.removeOffer(id);
    await this.audit.record(user.email, "offer.delete", item.slug, { title: item.title });
    return { ok: true };
  }
}
