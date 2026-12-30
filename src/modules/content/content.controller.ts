import { Controller, Get, Header, Param, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { NotFoundAppException } from "../../common/errors/app.exception";
import { ContentService } from "./content.service";
import { MediaService } from "./media.service";

@ApiTags("Website content (public)")
@Controller()
export class ContentController {
  constructor(
    private readonly content: ContentService,
    private readonly media: MediaService,
  ) {}

  @Get("content")
  @Header("Cache-Control", "public, max-age=60")
  @ApiOperation({ summary: "Gallery, banquet halls and current offers, in display order. Hidden items and offers outside their dates are left out." })
  list() {
    return this.content.publicContent();
  }

  @Get("media/:file")
  @ApiOperation({ summary: "A staff-uploaded picture. File names are content hashes, so responses are cacheable forever." })
  async file(@Param("file") file: string, @Res() res: Response) {
    const m = await this.media.read(file);
    if (!m) throw new NotFoundAppException("Picture");
    res
      .status(200)
      .set({ "content-type": m.contentType, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "cross-origin" })
      .end(Buffer.from(m.bytes));
  }
}
