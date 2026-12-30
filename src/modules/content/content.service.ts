import { Injectable } from "@nestjs/common";
import { AppException, NotFoundAppException } from "../../common/errors/app.exception";
import { istToday } from "../../common/utils/time.util";
import { PROMOS } from "../../domain/pricing/catalog";
import { GalleryRepository, HallsRepository, OffersRepository } from "./content.repository";
import type { BanquetHall, GalleryItem, Offer, PublicContent } from "./content.types";
import type { CreateGalleryDto, CreateHallDto, CreateOfferDto, UpdateGalleryDto, UpdateHallDto, UpdateOfferDto } from "./dto/content.dto";
import { MediaService } from "./media.service";

const CAT = { ROOMS: "Rooms", DINING: "Dining", EVENTS: "Events" } as const;

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "item";

/** Staff-managed website content. Writes validate picture references; reads shape the public payload. */
@Injectable()
export class ContentService {
  constructor(
    private readonly gallery: GalleryRepository,
    private readonly halls: HallsRepository,
    private readonly offers: OffersRepository,
    private readonly media: MediaService,
  ) {}

  /* ------------------------------------------------------------------ helpers */
  private async checkImage(ref: string | undefined) {
    if (ref?.startsWith("media/") && !(await this.media.exists(ref))) throw new AppException("That picture was not uploaded. Please upload it again.", 422, "VALIDATION");
  }

  private async uniqueSlug(base: string, taken: (slug: string) => Promise<boolean>) {
    let slug = base;
    for (let n = 2; await taken(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /** Known promo codes (the discount rules live in the pricing catalogue, not here). */
  promoCodes() {
    return Object.entries(PROMOS).map(([code, p]) => ({ code, label: p.label, percent: p.percent }));
  }

  private checkPromo(code: string | undefined | null, current?: string) {
    if (!code || code === current) return; // an existing code may stay even if it is not (or no longer) a live discount
    if (!(code in PROMOS)) throw new AppException(`“${code}” is not a discount that works at checkout. Choose one of: ${Object.keys(PROMOS).join(", ")}, or leave it empty.`, 422, "VALIDATION");
  }

  /* -------------------------------------------------------------------- admin */
  async adminList() {
    const [gallery, halls, offers] = await Promise.all([this.gallery.list(), this.halls.list(), this.offers.list()]);
    return { gallery, halls, offers: offers.map((o) => ({ ...o, promoLive: !!o.promoCode && o.promoCode in PROMOS })), promoCodes: this.promoCodes() };
  }

  async createGallery(b: CreateGalleryDto): Promise<GalleryItem> {
    await this.checkImage(b.image);
    return this.gallery.insert(b);
  }
  async updateGallery(id: string, b: UpdateGalleryDto): Promise<GalleryItem> {
    if (!(await this.gallery.find(id))) throw new NotFoundAppException("Gallery picture");
    await this.checkImage(b.image);
    return this.gallery.update(id, b);
  }
  async removeGallery(id: string) {
    const g = await this.gallery.find(id);
    if (!g) throw new NotFoundAppException("Gallery picture");
    await this.gallery.remove(id);
    return g;
  }
  reorderGallery(ids: string[]) {
    return this.gallery.reorder(ids);
  }

  async createHall(b: CreateHallDto): Promise<BanquetHall> {
    await this.checkImage(b.image);
    const slug = await this.uniqueSlug(slugify(b.name), (s) => this.halls.slugExists(s));
    const hall = await this.halls.insert({ ...b, slug });
    if (!hall) throw new AppException("A hall with that name was just created. Please try again.", 409, "CONFLICT");
    return hall;
  }
  async updateHall(id: string, b: UpdateHallDto): Promise<BanquetHall> {
    const cur = await this.halls.find(id);
    if (!cur) throw new NotFoundAppException("Hall");
    const capacity = b.capacity ?? cur.capacity;
    const seated = b.seated ?? cur.seated;
    if (seated > capacity) throw new AppException("Seated guests can't exceed total capacity", 422, "VALIDATION");
    await this.checkImage(b.image);
    return this.halls.update(id, b);
  }
  async removeHall(id: string) {
    const h = await this.halls.find(id);
    if (!h) throw new NotFoundAppException("Hall");
    await this.halls.remove(id);
    return h;
  }
  reorderHalls(ids: string[]) {
    return this.halls.reorder(ids);
  }

  async createOffer(b: CreateOfferDto): Promise<Offer> {
    this.checkPromo(b.promoCode);
    await this.checkImage(b.image);
    const slug = await this.uniqueSlug(slugify(b.title), (s) => this.offers.slugExists(s));
    const offer = await this.offers.insert({ ...b, slug });
    if (!offer) throw new AppException("An offer with that title was just created. Please try again.", 409, "CONFLICT");
    return offer;
  }
  async updateOffer(id: string, b: UpdateOfferDto): Promise<Offer> {
    const cur = await this.offers.find(id);
    if (!cur) throw new NotFoundAppException("Offer");
    this.checkPromo(b.promoCode, cur.promoCode);
    await this.checkImage(b.image);
    const from = b.validFrom === undefined ? cur.validFrom : (b.validFrom ?? undefined);
    const until = b.validUntil === undefined ? cur.validUntil : (b.validUntil ?? undefined);
    if (from && until && until < from) throw new AppException("The end date can't be before the start date", 422, "VALIDATION");
    return this.offers.update(id, b);
  }
  async removeOffer(id: string) {
    const o = await this.offers.find(id);
    if (!o) throw new NotFoundAppException("Offer");
    await this.offers.remove(id);
    return o;
  }
  reorderOffers(ids: string[]) {
    return this.offers.reorder(ids);
  }

  /* ------------------------------------------------------------------- public */
  async publicContent(today = istToday()): Promise<PublicContent> {
    const [gallery, halls, offers] = await Promise.all([this.gallery.list(true), this.halls.list(true), this.offers.list(true)]);
    return {
      gallery: gallery.map((g) => ({ id: g.id, title: g.title, cat: CAT[g.category], photo: g.image, tall: g.tall })),
      halls: halls.map(({ slug, name, capacity, seated, sqft, ceiling, blurb, image }) => ({ slug, name, capacity, seated, sqft, ceiling, blurb, image })),
      offers: offers
        .filter((o) => (!o.validFrom || o.validFrom <= today) && (!o.validUntil || o.validUntil >= today))
        .map((o) => ({ id: o.slug, title: o.title, badge: o.badge, desc: o.description, cta: o.ctaLabel, href: o.ctaHref, image: o.image, code: o.promoCode, terms: o.terms })),
    };
  }
}
