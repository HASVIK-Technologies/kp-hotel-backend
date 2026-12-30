import { Injectable } from "@nestjs/common";
import { isUniqueViolation } from "../../database/db-errors";
import { PrismaService } from "../../database/prisma.service";
import type { BanquetHall as DbHall, GalleryItem as DbGallery, Offer as DbOffer } from "../../generated/prisma";
import type { BanquetHall, GalleryItem, Offer } from "./content.types";

const dateOnly = (d: Date | null): string | undefined => (d ? d.toISOString().slice(0, 10) : undefined);
const toDate = (s: string | undefined | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

const toGallery = (r: DbGallery): GalleryItem => ({ id: r.id, title: r.title, category: r.category, image: r.imageRef, tall: r.tall, sortOrder: r.sortOrder, active: r.isActive });
const toHall = (r: DbHall): BanquetHall => ({
  id: r.id, slug: r.slug, name: r.name, capacity: r.capacity, seated: r.seated, sqft: r.sqft, ceiling: r.ceiling, blurb: r.blurb, image: r.imageRef, sortOrder: r.sortOrder, active: r.isActive,
});
const toOffer = (r: DbOffer): Offer => ({
  id: r.id, slug: r.slug, title: r.title, badge: r.badge, description: r.description, ctaLabel: r.ctaLabel, ctaHref: r.ctaHref, image: r.imageRef,
  promoCode: r.promoCode ?? undefined, terms: r.terms, validFrom: dateOnly(r.validFrom), validUntil: dateOnly(r.validUntil), sortOrder: r.sortOrder, active: r.isActive,
});

const order = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];

@Injectable()
export class MediaRepository {
  constructor(private readonly db: PrismaService) {}

  async record(m: { storageKey: string; contentType: string; sizeBytes: number; originalName: string; uploadedBy: string }) {
    await this.db.mediaAsset.upsert({ where: { storageKey: m.storageKey }, create: m, update: {} });
  }

  async exists(storageKey: string) {
    return !!(await this.db.mediaAsset.findUnique({ where: { storageKey }, select: { id: true } }));
  }
}

@Injectable()
export class GalleryRepository {
  constructor(private readonly db: PrismaService) {}

  async list(onlyActive = false) {
    return (await this.db.galleryItem.findMany({ where: onlyActive ? { isActive: true } : {}, orderBy: order })).map(toGallery);
  }
  async find(id: string) {
    const r = await this.db.galleryItem.findUnique({ where: { id } });
    return r ? toGallery(r) : undefined;
  }
  async insert(v: Omit<GalleryItem, "id" | "sortOrder">) {
    const max = await this.db.galleryItem.aggregate({ _max: { sortOrder: true } });
    return toGallery(await this.db.galleryItem.create({ data: { title: v.title, category: v.category, imageRef: v.image, tall: v.tall, isActive: v.active, sortOrder: (max._max.sortOrder ?? 0) + 1 } }));
  }
  async update(id: string, v: Partial<Omit<GalleryItem, "id" | "sortOrder">>) {
    return toGallery(await this.db.galleryItem.update({ where: { id }, data: { title: v.title, category: v.category, imageRef: v.image, tall: v.tall, isActive: v.active } }));
  }
  async remove(id: string) {
    await this.db.galleryItem.delete({ where: { id } });
  }
  /** Lists not mentioned in `ids` keep their relative order after the ones that are. */
  async reorder(ids: string[]) {
    await this.db.$transaction(ids.map((id, i) => this.db.galleryItem.updateMany({ where: { id }, data: { sortOrder: i + 1 } })));
  }
}

@Injectable()
export class HallsRepository {
  constructor(private readonly db: PrismaService) {}

  async list(onlyActive = false) {
    return (await this.db.banquetHall.findMany({ where: onlyActive ? { isActive: true } : {}, orderBy: order })).map(toHall);
  }
  async find(id: string) {
    const r = await this.db.banquetHall.findUnique({ where: { id } });
    return r ? toHall(r) : undefined;
  }
  async slugExists(slug: string) {
    return !!(await this.db.banquetHall.findUnique({ where: { slug }, select: { id: true } }));
  }
  /** @returns undefined when the slug is already taken. */
  async insert(v: Omit<BanquetHall, "id" | "sortOrder">) {
    const max = await this.db.banquetHall.aggregate({ _max: { sortOrder: true } });
    try {
      return toHall(
        await this.db.banquetHall.create({
          data: { slug: v.slug, name: v.name, capacity: v.capacity, seated: v.seated, sqft: v.sqft, ceiling: v.ceiling, blurb: v.blurb, imageRef: v.image, isActive: v.active, sortOrder: (max._max.sortOrder ?? 0) + 1 },
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) return undefined;
      throw e;
    }
  }
  async update(id: string, v: Partial<Omit<BanquetHall, "id" | "slug" | "sortOrder">>) {
    return toHall(
      await this.db.banquetHall.update({
        where: { id },
        data: { name: v.name, capacity: v.capacity, seated: v.seated, sqft: v.sqft, ceiling: v.ceiling, blurb: v.blurb, imageRef: v.image, isActive: v.active },
      }),
    );
  }
  async remove(id: string) {
    await this.db.banquetHall.delete({ where: { id } });
  }
  async reorder(ids: string[]) {
    await this.db.$transaction(ids.map((id, i) => this.db.banquetHall.updateMany({ where: { id }, data: { sortOrder: i + 1 } })));
  }
}

@Injectable()
export class OffersRepository {
  constructor(private readonly db: PrismaService) {}

  async list(onlyActive = false) {
    return (await this.db.offer.findMany({ where: onlyActive ? { isActive: true } : {}, orderBy: order })).map(toOffer);
  }
  async find(id: string) {
    const r = await this.db.offer.findUnique({ where: { id } });
    return r ? toOffer(r) : undefined;
  }
  async slugExists(slug: string) {
    return !!(await this.db.offer.findUnique({ where: { slug }, select: { id: true } }));
  }
  async insert(v: Omit<Offer, "id" | "sortOrder">) {
    const max = await this.db.offer.aggregate({ _max: { sortOrder: true } });
    try {
      return toOffer(
        await this.db.offer.create({
          data: {
            slug: v.slug, title: v.title, badge: v.badge, description: v.description, ctaLabel: v.ctaLabel, ctaHref: v.ctaHref, imageRef: v.image,
            promoCode: v.promoCode ?? null, terms: v.terms, validFrom: toDate(v.validFrom), validUntil: toDate(v.validUntil), isActive: v.active, sortOrder: (max._max.sortOrder ?? 0) + 1,
          },
        }),
      );
    } catch (e) {
      if (isUniqueViolation(e)) return undefined;
      throw e;
    }
  }
  /** `promoCode`, `validFrom` and `validUntil` accept null to clear them. */
  async update(id: string, v: Partial<Omit<Offer, "id" | "slug" | "sortOrder" | "promoCode" | "validFrom" | "validUntil">> & { promoCode?: string | null; validFrom?: string | null; validUntil?: string | null }) {
    return toOffer(
      await this.db.offer.update({
        where: { id },
        data: {
          title: v.title, badge: v.badge, description: v.description, ctaLabel: v.ctaLabel, ctaHref: v.ctaHref, imageRef: v.image, terms: v.terms, isActive: v.active,
          promoCode: v.promoCode, validFrom: v.validFrom === undefined ? undefined : toDate(v.validFrom), validUntil: v.validUntil === undefined ? undefined : toDate(v.validUntil),
        },
      }),
    );
  }
  async remove(id: string) {
    await this.db.offer.delete({ where: { id } });
  }
  async reorder(ids: string[]) {
    await this.db.$transaction(ids.map((id, i) => this.db.offer.updateMany({ where: { id }, data: { sortOrder: i + 1 } })));
  }
}
