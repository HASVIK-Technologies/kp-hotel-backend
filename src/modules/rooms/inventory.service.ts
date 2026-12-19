import { Injectable } from "@nestjs/common";
import { AppException, SoldOutException } from "../../common/errors/app.exception";
import { InventoryRepository } from "./inventory.repository";
import { RoomsService } from "./rooms.service";

export const nightsList = (checkIn: string, checkOut: string): string[] => {
  const out: string[] = [];
  for (let d = Date.parse(checkIn); d < Date.parse(checkOut); d += 86400_000) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
};

/** Availability and reservation of rooms per night. Concurrency safety lives in {@link InventoryRepository}. */
@Injectable()
export class InventoryService {
  constructor(
    private readonly repo: InventoryRepository,
    private readonly rooms: RoomsService,
  ) {}

  /** How many rooms of this type are still free on every night of [checkIn, checkOut). */
  async availableRooms(slug: string, checkIn: string, checkOut: string): Promise<number> {
    const room = await this.rooms.find(slug);
    if (!room || !room.active) return 0;
    const booked = await this.repo.bookedByNight(slug, checkIn, checkOut);
    const nights = nightsList(checkIn, checkOut);
    return Math.max(0, Math.min(...nights.map((n) => room.inventory - (booked.get(n) ?? 0))));
  }

  /** Atomically reserve `qty` rooms for each night (all-or-nothing, never oversells). */
  async reserveNights(slug: string, checkIn: string, checkOut: string, qty: number) {
    const room = await this.rooms.find(slug);
    if (!room || !room.active) throw new SoldOutException();
    const nights = nightsList(checkIn, checkOut);
    if (nights.length === 0 || nights.length > 30) throw new AppException("Stays must be between 1 and 30 nights");
    if (!(await this.repo.reserve(slug, nights, qty))) throw new SoldOutException();
  }

  async releaseNights(slug: string, checkIn: string, checkOut: string, qty: number) {
    await this.repo.release(slug, nightsList(checkIn, checkOut), qty);
  }
}
