import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../storage/storage.service";
import { MediaRepository } from "./content.repository";

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MEDIA_FILE = /^[a-f0-9]{64}\.(jpg|png|webp)$/;

const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
type Ext = keyof typeof TYPES;

/** Identify an image by its first bytes. The client-supplied name and content type are never trusted. SVG is deliberately unsupported (it can carry script). */
export function sniffImage(b: Uint8Array): Ext | undefined {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  const tag = (o: number, s: string) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b.length > 12 && tag(0, "RIFF") && tag(8, "WEBP")) return "webp";
  return undefined;
}

/**
 * Staff-uploaded pictures. Files are content-addressed (`media/<sha256>.<ext>`): the same picture is stored once, a
 * stored file never changes, and so it can be cached by browsers and the CDN forever. They go through the same
 * StorageService as invoices (filesystem locally, S3 on AWS) and are served publicly by `GET /media/:file`.
 * With MEDIA_BUCKET + MEDIA_PUBLIC_URL set they instead go to a public S3 bucket and the returned ref is the full https URL.
 */
@Injectable()
export class MediaService {
  constructor(
    private readonly storage: StorageService,
    private readonly repo: MediaRepository,
  ) {}

  async upload(input: { filename: string; dataBase64: string }, actor: string): Promise<{ ref: string; sizeBytes: number }> {
    const bytes = Buffer.from(input.dataBase64, "base64");
    if (bytes.length === 0) throw new AppException("The file is empty", 422, "VALIDATION");
    if (bytes.length > MAX_UPLOAD_BYTES) throw new AppException(`The picture is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB). Please use a smaller one.`, 413, "TOO_LARGE");
    const ext = sniffImage(bytes);
    if (!ext) throw new AppException("Only JPG, PNG or WebP pictures can be uploaded", 422, "UNSUPPORTED_TYPE");

    const file = `${createHash("sha256").update(bytes).digest("hex")}.${ext}`;
    const key = `media/${file}`;
    if (this.storage.publicMediaEnabled) {
      // S3 mode: the picture goes to the public media bucket and the full URL is what gets saved in the database
      const url = await this.storage.putPublic(key, bytes, TYPES[ext]);
      await this.repo.record({ storageKey: key, contentType: TYPES[ext], sizeBytes: bytes.length, originalName: input.filename.slice(0, 200), uploadedBy: actor });
      return { ref: url, sizeBytes: bytes.length };
    }
    if (!(await this.storage.get(key))) {
      try {
        await this.storage.put(key, bytes, TYPES[ext]);
      } catch (e) {
        // a concurrent upload of the identical picture wins the race: same bytes, same key
        if (!(await this.storage.get(key))) throw e;
      }
    }
    await this.repo.record({ storageKey: key, contentType: TYPES[ext], sizeBytes: bytes.length, originalName: input.filename.slice(0, 200), uploadedBy: actor });
    return { ref: key, sizeBytes: bytes.length };
  }

  /** Bytes + type for the public media route; undefined for anything that isn't a valid stored file name. */
  async read(file: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
    if (!MEDIA_FILE.test(file)) return undefined;
    const bytes = await this.storage.get(`media/${file}`);
    return bytes ? { bytes, contentType: TYPES[file.split(".")[1] as Ext] } : undefined;
  }

  exists(ref: string) {
    return this.repo.exists(ref);
  }
}
