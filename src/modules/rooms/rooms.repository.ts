import { Injectable } from "@nestjs/common";
import { isUniqueViolation } from "../../database/db-errors";
import { iso, num, numOrUndefined } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { Room as DbRoom } from "../../generated/prisma";
import type { AmenityFlag, Room, RoomType, RoomView } from "./room.types";

const roomInclude = {
  images: { orderBy: { position: "asc" as const } },
  amenities: { orderBy: { position: "asc" as const }, include: { amenity: true } },
};

type RoomRow = DbRoom & {
  images: { imageRef: string }[];
  amenities: { listing: "FLAG" | "LISTED"; amenity: { name: string } }[];
};

const toRoom = (r: RoomRow): Room => ({
  slug: r.slug,
  name: r.name,
  type: r.type as RoomType,
  view: r.view as RoomView,
  headline: r.headline,
  blurb: r.blurb,
  description: r.description,
  price: num(r.basePriceRupees),
  mrp: numOrUndefined(r.listPriceRupees),
  maxGuests: r.maxGuests,
  beds: r.bedConfiguration,
  size: num(r.sizeSqm),
  rating: num(r.ratingAverage),
  reviews: r.reviewCount,
  amenityFlags: r.amenities.filter((a) => a.listing === "FLAG").map((a) => a.amenity.name as AmenityFlag),
  amenities: r.amenities.filter((a) => a.listing === "LISTED").map((a) => a.amenity.name),
  images: r.images.map((i) => i.imageRef),
  inventory: r.totalUnits,
  active: r.isActive,
  sortOrder: r.sortOrder,
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
});

const scalars = (room: Room) => ({
  name: room.name,
  type: room.type,
  view: room.view,
  headline: room.headline,
  blurb: room.blurb,
  description: room.description,
  basePriceRupees: room.price,
  listPriceRupees: room.mrp ?? null,
  maxGuests: room.maxGuests,
  bedConfiguration: room.beds,
  sizeSqm: room.size,
  ratingAverage: room.rating,
  reviewCount: room.reviews,
  totalUnits: room.inventory,
  isActive: room.active,
  sortOrder: room.sortOrder,
});

/** Persistence for room categories. Listing order = `sortOrder`, then slug. */
@Injectable()
export class RoomsRepository {
  constructor(private readonly db: PrismaService) {}

  async find(slug: string): Promise<Room | undefined> {
    const row = await this.db.room.findUnique({ where: { slug }, include: roomInclude });
    return row ? toRoom(row as unknown as RoomRow) : undefined;
  }

  async list(): Promise<Room[]> {
    const rows = await this.db.room.findMany({ orderBy: [{ sortOrder: "asc" }, { slug: "asc" }], include: roomInclude });
    return rows.map((r) => toRoom(r as unknown as RoomRow));
  }

  /** @returns false when the slug already exists. */
  async insert(room: Room): Promise<boolean> {
    try {
      await this.db.$transaction(async (tx) => {
        await this.ensureAmenities(tx, room);
        await tx.room.create({
          data: {
            slug: room.slug,
            ...scalars(room),
            createdAt: new Date(room.createdAt),
            images: { create: room.images.map((imageRef, position) => ({ imageRef, position })) },
            amenities: { create: this.amenityLinks(room) },
          },
        });
      });
      return true;
    } catch (e) {
      if (isUniqueViolation(e)) return false;
      throw e;
    }
  }

  /** Replaces the room's scalar fields, images and amenity links in one transaction. */
  async save(room: Room) {
    await this.db.$transaction(async (tx) => {
      await this.ensureAmenities(tx, room);
      const current = await tx.room.findUniqueOrThrow({ where: { slug: room.slug }, select: { id: true } });
      await tx.roomImage.deleteMany({ where: { roomId: current.id } });
      await tx.roomAmenity.deleteMany({ where: { roomId: current.id } });
      await tx.room.update({
        where: { id: current.id },
        data: {
          ...scalars(room),
          images: { create: room.images.map((imageRef, position) => ({ imageRef, position })) },
          amenities: { create: this.amenityLinks(room) },
        },
      });
    });
  }

  private allAmenityNames(room: Room) {
    return [...new Set([...room.amenityFlags, ...room.amenities])];
  }

  private async ensureAmenities(tx: Pick<PrismaService, "amenity">, room: Room) {
    await tx.amenity.createMany({ data: this.allAmenityNames(room).map((name) => ({ name })), skipDuplicates: true });
  }

  private amenityLinks(room: Room) {
    return [
      ...room.amenityFlags.map((name, position) => ({ listing: "FLAG" as const, position, amenity: { connect: { name } } })),
      ...room.amenities.map((name, position) => ({ listing: "LISTED" as const, position, amenity: { connect: { name } } })),
    ];
  }
}
