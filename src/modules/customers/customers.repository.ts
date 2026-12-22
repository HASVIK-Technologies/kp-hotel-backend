import { Injectable } from "@nestjs/common";
import { isUniqueViolation } from "../../database/db-errors";
import { iso, undef } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";
import type { Customer as CustomerRow } from "../../generated/prisma";
import type { Customer } from "./customer.types";


const toCustomer = (c: CustomerRow): Customer => ({
  id: c.publicId,
  name: c.name,
  company: c.company,
  gstin: c.gstin,
  stateCode: c.stateCode,
  email: c.email,
  mobile: undef(c.mobile),
  address: undef(c.address),
  creditDays: c.creditDays,
  createdAt: iso(c.createdAt),
});

@Injectable()
export class CustomersRepository {
  constructor(private readonly db: PrismaService) {}

  async list(): Promise<Customer[]> {
    return (await this.db.customer.findMany({ orderBy: { createdAt: "desc" }, take: 1000 })).map(toCustomer);
  }

  async find(id: string): Promise<Customer | undefined> {
    const row = await this.db.customer.findUnique({ where: { publicId: id } });
    return row ? toCustomer(row) : undefined;
  }

  async customerIdForGstin(gstin: string): Promise<string | undefined> {
    return (await this.db.customer.findUnique({ where: { gstin }, select: { publicId: true } }))?.publicId;
  }

  /** @returns false when the GSTIN (or customer id) is already registered; the database unique constraint is the guard. */
  async insert(c: Customer): Promise<boolean> {
    try {
      await this.db.customer.create({
        data: {
          publicId: c.id,
          name: c.name,
          company: c.company,
          gstin: c.gstin,
          stateCode: c.stateCode,
          email: c.email,
          mobile: c.mobile ?? null,
          address: c.address ?? null,
          creditDays: c.creditDays,
          createdAt: new Date(c.createdAt),
        },
      });
      return true;
    } catch (e) {
      if (isUniqueViolation(e)) return false;
      throw e;
    }
  }

  async updateContact(c: Customer) {
    await this.db.customer.update({
      where: { publicId: c.id },
      data: { name: c.name, company: c.company, email: c.email, mobile: c.mobile ?? null, address: c.address ?? null, creditDays: c.creditDays },
    });
  }
}
