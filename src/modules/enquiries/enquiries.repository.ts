import { Injectable } from "@nestjs/common";
import type { Enquiry as EnquiryRow, Prisma } from "../../generated/prisma";
import { iso, undef, ymdOrUndefined } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { Enquiry } from "./enquiry.types";

const toEnquiry = (e: EnquiryRow): Enquiry => ({
  id: e.publicId,
  kind: e.kind,
  name: e.name,
  email: undef(e.email),
  mobile: undef(e.mobile),
  date: ymdOrUndefined(e.eventDate),
  summary: e.summary,
  details: e.details as Record<string, unknown>,
  status: e.status,
  createdAt: iso(e.createdAt),
});

@Injectable()
export class EnquiriesRepository {
  constructor(private readonly db: PrismaService) {}

  async insert(e: Enquiry) {
    await this.db.enquiry.create({
      data: {
        publicId: e.id,
        kind: e.kind,
        name: e.name,
        email: e.email ?? null,
        mobile: e.mobile ?? null,
        eventDate: e.date ? new Date(e.date) : null,
        summary: e.summary,
        details: e.details as Prisma.InputJsonValue,
        status: e.status,
        createdAt: new Date(e.createdAt),
      },
    });
  }

  async list(limit: number): Promise<Enquiry[]> {
    return (await this.db.enquiry.findMany({ orderBy: { createdAt: "desc" }, take: limit })).map(toEnquiry);
  }

  /** @returns false when no enquiry has that id. */
  async setStatus(id: string, status: Enquiry["status"]): Promise<boolean> {
    return (await this.db.enquiry.updateMany({ where: { publicId: id }, data: { status } })).count === 1;
  }

  async subscribe(email: string) {
    const normalised = email.toLowerCase();
    await this.db.newsletterSubscription.upsert({ where: { email: normalised }, create: { email: normalised }, update: { subscribedAt: new Date() } });
  }
}
