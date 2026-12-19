/** Raised when a guarded write (optimistic version check, status precondition) matched no row. Callers retry or report a conflict. */
export class OptimisticLockError extends Error {
  constructor(message = "The record was changed by another request") {
    super(message);
    this.name = "OptimisticLockError";
  }
}

export const isOptimisticLock = (error: unknown): error is OptimisticLockError => error instanceof OptimisticLockError;

/** Prisma P2002: a unique constraint rejected the write (duplicate natural key). */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
