import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { isUniqueViolation } from "../../database/db-errors";
import { iso, isoOrUndefined, num, undef, ymd } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { TaxRule } from "../../domain/tax";
import type { Booking, BookingStatus } from "./booking.types";

/** A booking as stored: the public fields plus internal pricing/bookkeeping fields that never leave the API. */
export type StoredBooking = Booking & { rulesSnapshot: TaxRule[]; attempts: number; roomPriceRupees: number; invoiceCreating?: string };

const include = {
  room: { select: { slug: true } },
  guests: { orderBy: { position: "asc" as const } },
  addons: true,
  invoice: { select: { publicId: true, number: true } },
} satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof include }>;

const SOURCE_FROM_DB: Record<string, Booking["source"]> = { Website: "Website", Phone: "Phone", WalkIn: "Walk-in", OTA: "OTA" };
const SOURCE_TO_DB: Record<Booking["source"], "Website" | "Phone" | "WalkIn" | "OTA"> = { Website: "Website", Phone: "Phone", "Walk-in": "WalkIn", OTA: "OTA" };

const toStored = (b: BookingRow): StoredBooking => {
  const g = b.guests[0];
  return {
    ref: b.ref,
    status: b.status as BookingStatus,
    roomSlug: b.room.slug,
    roomName: b.roomName,
    image: b.roomImage ?? "",
    checkIn: ymd(b.checkIn),
    checkOut: ymd(b.checkOut),
    nights: b.nights,
    rooms: b.roomCount,
    adults: b.adults,
    children: b.children,
    ratePlan: b.ratePlan,
    addonIds: b.addons.map((a) => a.addonCode).sort(),
    promo: undef(b.promoCode),
    guest: { name: g?.fullName ?? "", email: g?.email ?? "", mobile: g?.mobile ?? "", company: undef(g?.company ?? null), gstin: undef(g?.gstin ?? null), requests: undef(g?.specialRequests ?? null) },
    payMode: b.payMode,
    totalPaise: b.totalPaise,
    invoiceId: b.invoice?.publicId,
    invoiceNumber: b.invoice?.number,
    holdExpiresAt: isoOrUndefined(b.holdExpiresAt),
    createdAt: iso(b.createdAt),
    source: SOURCE_FROM_DB[b.source] ?? "Website",
    cancelledAt: isoOrUndefined(b.cancelledAt),
    rulesSnapshot: b.taxRuleSnapshot as unknown as TaxRule[],
    attempts: b.paymentAttempts,
    roomPriceRupees: num(b.roomRateRupees),
    invoiceCreating: isoOrUndefined(b.invoiceClaimedAt),
  };
};

@Injectable()
export class BookingsRepository {
  constructor(private readonly db: PrismaService) {}

  async find(ref: string): Promise<StoredBooking | undefined> {
    const row = await this.db.booking.findUnique({ where: { ref }, include });
    return row ? toStored(row) : undefined;
  }

  async list(limit: number): Promise<StoredBooking[]> {
    return (await this.db.booking.findMany({ orderBy: { createdAt: "desc" }, take: limit, include })).map(toStored);
  }

  /** Bookings whose payment hold expires at or before `beforeIso`, oldest first. */
  async listHolds(beforeIso: string): Promise<StoredBooking[]> {
    const rows = await this.db.booking.findMany({ where: { holdExpiresAt: { not: null, lte: new Date(beforeIso) } }, orderBy: { holdExpiresAt: "asc" }, include });
    return rows.map(toStored);
  }

  /** @returns false when the reference is already taken. */
  async insert(b: StoredBooking): Promise<boolean> {
    try {
      await this.db.booking.create({
        data: {
          ref: b.ref,
          status: b.status,
          room: { connect: { slug: b.roomSlug } },
          roomName: b.roomName,
          roomImage: b.image || null,
          roomRateRupees: b.roomPriceRupees,
          checkIn: new Date(b.checkIn),
          checkOut: new Date(b.checkOut),
          nights: b.nights,
          roomCount: b.rooms,
          adults: b.adults,
          children: b.children,
          ratePlan: b.ratePlan,
          promoCode: b.promo ?? null,
          payMode: b.payMode,
          source: SOURCE_TO_DB[b.source],
          totalPaise: b.totalPaise,
          holdExpiresAt: b.holdExpiresAt ? new Date(b.holdExpiresAt) : null,
          paymentAttempts: b.attempts,
          taxRuleSnapshot: b.rulesSnapshot as unknown as Prisma.InputJsonValue,
          createdAt: new Date(b.createdAt),
          guests: {
            create: [{ position: 0, fullName: b.guest.name, email: b.guest.email, mobile: b.guest.mobile, company: b.guest.company ?? null, gstin: b.guest.gstin ?? null, specialRequests: b.guest.requests ?? null }],
          },
          addons: { create: [...new Set(b.addonIds)].map((addonCode) => ({ addonCode })) },
        },
      });
      return true;
    } catch (e) {
      if (isUniqueViolation(e)) return false;
      throw e;
    }
  }

  async setAttempts(ref: string, attempts: number) {
    await this.db.booking.update({ where: { ref }, data: { paymentAttempts: attempts } });
  }

  /** Hold → confirmed (paid online). */
  async markConfirmed(b: StoredBooking) {
    await this.db.booking.update({ where: { ref: b.ref }, data: { status: "CONFIRMED", holdExpiresAt: null } });
  }

  /** Claims the right to create the booking's invoice. Returns false if another request holds a fresh claim. */
  async claimInvoiceCreation(ref: string): Promise<boolean> {
    const stale = new Date(Date.now() - 60_000);
    const claimed = await this.db.booking.updateMany({
      where: { ref, invoiceId: null, OR: [{ invoiceClaimedAt: null }, { invoiceClaimedAt: { lt: stale } }] },
      data: { invoiceClaimedAt: new Date() },
    });
    return claimed.count === 1;
  }

  async attachInvoice(ref: string, invoicePublicId: string, totalPaise: number) {
    await this.db.booking.update({ where: { ref }, data: { invoice: { connect: { publicId: invoicePublicId } }, totalPaise, invoiceClaimedAt: null } });
  }

  async markCancelled(b: StoredBooking) {
    await this.db.booking.update({ where: { ref: b.ref }, data: { status: "CANCELLED", cancelledAt: new Date(), holdExpiresAt: null } });
  }

  /** PENDING_PAYMENT → EXPIRED. Returns false if the booking was no longer pending. */
  async markExpired(b: StoredBooking): Promise<boolean> {
    const changed = await this.db.booking.updateMany({ where: { ref: b.ref, status: "PENDING_PAYMENT" }, data: { status: "EXPIRED", holdExpiresAt: null } });
    return changed.count === 1;
  }

  async setStatus(ref: string, status: BookingStatus) {
    await this.db.booking.update({ where: { ref }, data: { status } });
  }
}
