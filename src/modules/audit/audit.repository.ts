import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { iso, undef } from "../../database/mappers";
import { PrismaService } from "../../database/prisma.service";

export interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  target: string;
  detail?: Record<string, unknown>;
}

@Injectable()
export class AuditRepository {
  constructor(private readonly db: PrismaService) {}

  async append(actor: string, action: string, target: string, detail?: Record<string, unknown>) {
    await this.db.auditLog.create({ data: { actorEmail: actor, action, target, detail: (detail ?? undefined) as Prisma.InputJsonValue | undefined } });
  }

  async recent(limit: number): Promise<AuditEntry[]> {
    const rows = await this.db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: limit });
    return rows.map((r) => ({ at: iso(r.createdAt), actor: r.actorEmail, action: r.action, target: r.target, detail: undef(r.detail as Record<string, unknown> | null) }));
  }
}
