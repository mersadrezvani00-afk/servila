import { Prisma } from "@prisma/client";

export const TABLE_SESSION_TIMEOUT_MINUTES = 120;

export const TABLE_SESSION_TRANSACTION_ATTEMPTS = 8;

// Retry the entire Serializable transaction, never a statement in an aborted one.
// Callbacks must contain database work only: external side effects are not replayed.
export async function retryTableSessionTransaction<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const target = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : undefined;
      const activeSessionCollision =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002" &&
        (Array.isArray(target)
          ? target.length === 1 && target[0] === "tableId" && error.meta?.modelName === "TableSession"
          : target === "table_sessions_one_active_per_table_idx");
      const serializationConflict =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";

      if (attempt + 1 >= TABLE_SESSION_TRANSACTION_ATTEMPTS || (!serializationConflict && !activeSessionCollision)) {
        throw error;
      }

      // Stagger independent phones instead of making them collide on every retry.
      const windowMs = Math.min(25 * 2 ** attempt, 250);
      const delayMs = Math.floor(windowMs / 2 + Math.random() * windowMs / 2);
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

type TableSessionTransaction = Pick<Prisma.TransactionClient, "tableSession">;

export function tableSessionTimeoutDate(now = new Date()) {
  return new Date(now.getTime() - TABLE_SESSION_TIMEOUT_MINUTES * 60 * 1000);
}

export async function closeExpiredTableSessions(
  transaction: TableSessionTransaction,
  restaurantId: string,
  now = new Date(),
) {
  await transaction.tableSession.updateMany({
    where: {
      restaurantId,
      status: "ACTIVE",
      lastActivityAt: { lt: tableSessionTimeoutDate(now) },
    },
    data: {
      status: "CLOSED",
      endedAt: now,
      lastActivityAt: now,
    },
  });
}

export async function startOrTouchTableSession(
  transaction: TableSessionTransaction,
  restaurantId: string,
  tableId: string,
  now = new Date(),
) {
  await closeExpiredTableSessions(transaction, restaurantId, now);

  const existingSession = await transaction.tableSession.findFirst({
    where: {
      restaurantId,
      tableId,
      status: "ACTIVE",
    },
    select: {
      id: true,
      startedAt: true,
      lastActivityAt: true,
    },
  });

  if (existingSession) {
    await transaction.tableSession.updateMany({
      where: {
        id: existingSession.id,
        restaurantId,
        tableId,
        status: "ACTIVE",
      },
      data: { lastActivityAt: now },
    });

    return {
      ...existingSession,
      lastActivityAt: now,
    };
  }

  // A uniqueness/serialization failure aborts PostgreSQL's transaction. Let the
  // caller retry it with a fresh snapshot rather than querying the aborted one.
  return transaction.tableSession.create({
    data: {
      restaurantId,
      tableId,
      status: "ACTIVE",
      startedAt: now,
      lastActivityAt: now,
    },
    select: {
      id: true,
      startedAt: true,
      lastActivityAt: true,
    },
  });
}
