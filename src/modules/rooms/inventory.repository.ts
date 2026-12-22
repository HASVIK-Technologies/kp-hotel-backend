import { Injectable } from "@nestjs/common";
import { OptimisticLockError, isOptimisticLock } from "../../database/db-errors";
import { ymd } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";

/**
 * Per-night room counters (`room_inventory`). Reservation is one guarded UPSERT per night inside a transaction:
 * the row lock taken by ON CONFLICT serialises concurrent bookings and the WHERE clause refuses to exceed the
 * room's total units, so inventory can never be oversold. Nights are always processed in ascending order,
 * which prevents deadlocks between overlapping stays.
 */
@Injectable()
export class InventoryRepository {
  constructor(private readonly db: PrismaService) {}

  /** night (yyyy-mm-dd) → rooms already booked, for [from, toExclusive). */
  async bookedByNight(slug: string, from: string, toExclusive: string): Promise<Map<string, number>> {
    const rows = await this.db.roomInventory.findMany({
      where: { room: { slug }, stayDate: { gte: new Date(from), lt: new Date(toExclusive) } },
      select: { stayDate: true, bookedUnits: true },
    });
    return new Map(rows.map((r) => [ymd(r.stayDate), r.bookedUnits]));
  }

  /** @returns false (and changes nothing) when any night cannot take `qty` more rooms. */
  async reserve(slug: string, nights: string[], qty: number): Promise<boolean> {
    try {
      await this.db.$transaction(async (tx) => {
        for (const night of [...nights].sort()) {
          const changed = await tx.$executeRaw`
            INSERT INTO room_inventory (room_id, stay_date, booked_units, updated_at)
            SELECT r.id, ${night}::date, ${qty}::int, now() FROM rooms r
            WHERE r.slug = ${slug} AND r.is_active AND ${qty}::int <= r.total_units
            ON CONFLICT (room_id, stay_date) DO UPDATE
              SET booked_units = room_inventory.booked_units + EXCLUDED.booked_units, updated_at = now()
              WHERE room_inventory.booked_units + EXCLUDED.booked_units <= (SELECT total_units FROM rooms WHERE id = room_inventory.room_id)`;
          if (changed !== 1) throw new OptimisticLockError("Sold out");
        }
      });
      return true;
    } catch (e) {
      if (isOptimisticLock(e)) return false;
      throw e;
    }
  }

  /** All-or-nothing release; silently does nothing when the counters don't hold `qty` for every night. */
  async release(slug: string, nights: string[], qty: number): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        const changed = await tx.$executeRaw`
          UPDATE room_inventory SET booked_units = booked_units - ${qty}::int, updated_at = now()
          WHERE room_id = (SELECT id FROM rooms WHERE slug = ${slug})
            AND stay_date = ANY(${nights}::date[]) AND booked_units >= ${qty}::int`;
        if (changed !== nights.length) throw new OptimisticLockError();
      });
    } catch (e) {
      if (!isOptimisticLock(e)) throw e;
    }
  }
}
