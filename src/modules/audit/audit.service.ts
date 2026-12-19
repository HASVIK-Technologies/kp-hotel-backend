import { Injectable } from "@nestjs/common";
import { AuditRepository, type AuditEntry } from "./audit.repository";

export type { AuditEntry };

/** Append-only audit trail of every staff mutation. */
@Injectable()
export class AuditService {
  constructor(private readonly repo: AuditRepository) {}

  record(actor: string, action: string, target: string, detail?: Record<string, unknown>) {
    return this.repo.append(actor, action, target, detail);
  }

  /** Newest first. */
  recent(limit = 200): Promise<AuditEntry[]> {
    return this.repo.recent(limit);
  }
}
