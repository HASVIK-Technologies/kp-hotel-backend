import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "../generated/prisma";
import { AppConfig } from "../config/app-config.service";

/**
 * The single Prisma client for the application. Entity-specific access lives in the repositories
 * (users, rooms, bookings, invoices, …); this class only owns the connection and reference-number counters.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: AppConfig) {
    super({ datasources: { db: { url: config.env.DATABASE_URL } } });
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log("Connected to PostgreSQL");
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** Atomically increments and returns a named counter (invoice, credit-note and receipt number series). */
  async nextCounter(name: string): Promise<number> {
    const counter = await this.counter.upsert({
      where: { name },
      create: { name, value: 1 },
      update: { value: { increment: 1 } },
    });
    return counter.value;
  }
}
