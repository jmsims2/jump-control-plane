/**
 * Customers the rep set aside: snoozed until a time, or done until something new happens.
 * The rep's own to-do state, so it stays here and is never written to the CRM. Whether a
 * customer is still set aside is decided by clients from live data; this only remembers.
 *
 * @module record/CustomerSnoozes
 */
import {
  CommandId,
  CustomerSnooze,
  CustomerSnoozeError,
  type SnoozeCustomerInput,
  type ThreadId,
  type ThreadRecordKey,
  type UnsnoozeCustomerInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

export class CustomerSnoozes extends Context.Service<
  CustomerSnoozes,
  {
    readonly list: Effect.Effect<ReadonlyArray<CustomerSnooze>, CustomerSnoozeError>;
    readonly snooze: (input: SnoozeCustomerInput) => Effect.Effect<void, CustomerSnoozeError>;
    readonly unsnooze: (input: UnsnoozeCustomerInput) => Effect.Effect<void, CustomerSnoozeError>;
  }
>()("t3/record/CustomerSnoozes") {}

/** Woken snoozes the rep never opened stop mattering after this. */
const KEEP_WOKEN_DAYS = 14;

const nowMs = DateTime.now.pipe(Effect.map(DateTime.toEpochMillis));

const failed = (cause: unknown) =>
  new CustomerSnoozeError({
    reason: "failed",
    detail: cause instanceof Error && cause.message !== "" ? cause.message : "Could not save.",
  });

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const random = yield* SecureRandom.SecureRandom;
  const uuid = random.uuidV4().pipe(Effect.orDie);

  // The fork owns this table, so it is created here rather than in upstream's numbered migrations.
  yield* sql`
    CREATE TABLE IF NOT EXISTS customer_snoozes (
      source TEXT NOT NULL,
      host TEXT NOT NULL,
      entity TEXT NOT NULL,
      id TEXT NOT NULL,
      until TEXT,
      snoozed_at TEXT NOT NULL,
      PRIMARY KEY (source, host, entity, id)
    )
  `.pipe(Effect.orDie);

  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: CustomerSnooze,
    execute: () =>
      sql`SELECT source, host, entity, id, until, snoozed_at AS "snoozedAt" FROM customer_snoozes`,
  });

  const normalized = (key: ThreadRecordKey) => ({
    source: key.source,
    host: key.host.trim().toLowerCase(),
    entity: key.entity,
    id: key.id.trim().toLowerCase(),
  });

  const find = (key: ThreadRecordKey) => {
    const row = normalized(key);
    return SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: CustomerSnooze,
      execute: () => sql`
        SELECT source, host, entity, id, until, snoozed_at AS "snoozedAt" FROM customer_snoozes
        WHERE source = ${row.source} AND host = ${row.host} AND entity = ${row.entity} AND id = ${row.id}
      `,
    })(undefined);
  };

  const remove = (key: ThreadRecordKey) => {
    const row = normalized(key);
    return sql`
      DELETE FROM customer_snoozes
      WHERE source = ${row.source} AND host = ${row.host} AND entity = ${row.entity} AND id = ${row.id}
    `;
  };

  // A conversation can be mid-run or gone; the customer is still set aside.
  const eachThread = <E>(
    threadIds: ReadonlyArray<ThreadId>,
    apply: (threadId: ThreadId) => Effect.Effect<unknown, E>,
  ) =>
    Effect.forEach(
      threadIds,
      (threadId) =>
        apply(threadId).pipe(
          Effect.catch((error) =>
            Effect.logWarning("customer-snoozes.thread-failed", { threadId, error }),
          ),
        ),
      { discard: true },
    );

  /** Wakes the conversations a timed customer snooze put to sleep, and no others. */
  const wakeThreads = (previous: CustomerSnooze, threadIds: ReadonlyArray<ThreadId>) =>
    previous.until === null
      ? Effect.void
      : eachThread(threadIds, (threadId) =>
          Effect.gen(function* () {
            const shell = yield* orchestrator.getThreadShell(threadId);
            const snoozedUntil = shell?.snoozedUntil;
            if (
              snoozedUntil == null ||
              DateTime.toEpochMillis(snoozedUntil) !== Date.parse(previous.until ?? "")
            ) {
              return;
            }
            yield* threads.dispatch({
              type: "thread.unsnooze",
              commandId: CommandId.make(`server:customer-unsnooze:${yield* uuid}`),
              threadId,
              reason: "user",
            });
          }),
        );

  const list = listRows(undefined).pipe(
    Effect.mapError(failed),
    Effect.withSpan("CustomerSnoozes.list"),
  );

  const snooze = Effect.fn("CustomerSnoozes.snooze")(function* (input: SnoozeCustomerInput) {
    const now = yield* nowMs;
    if (input.until !== null && Date.parse(input.until) <= now) {
      return yield* new CustomerSnoozeError({
        reason: "past",
        detail: "That time has passed. Choose another time.",
      });
    }
    const previous = yield* find(input.record).pipe(Effect.mapError(failed));
    if (Option.isSome(previous)) yield* wakeThreads(previous.value, input.threadIds);
    const cutoff = DateTime.formatIso(
      DateTime.subtract(DateTime.makeUnsafe(now), { days: KEEP_WOKEN_DAYS }),
    );
    yield* sql`DELETE FROM customer_snoozes WHERE until IS NOT NULL AND until < ${cutoff}`.pipe(
      Effect.mapError(failed),
    );
    const row = normalized(input.record);
    const snoozedAt = DateTime.formatIso(DateTime.makeUnsafe(now));
    yield* sql`
      INSERT INTO customer_snoozes (source, host, entity, id, until, snoozed_at)
      VALUES (${row.source}, ${row.host}, ${row.entity}, ${row.id}, ${input.until}, ${snoozedAt})
      ON CONFLICT (source, host, entity, id)
      DO UPDATE SET until = excluded.until, snoozed_at = excluded.snoozed_at
    `.pipe(Effect.mapError(failed));
    const until = input.until;
    if (until === null) return;
    yield* eachThread(input.threadIds, (threadId) =>
      Effect.gen(function* () {
        yield* threads.dispatch({
          type: "thread.snooze",
          commandId: CommandId.make(`server:customer-snooze:${yield* uuid}`),
          threadId,
          snoozedUntil: until,
        });
      }),
    );
  });

  const unsnooze = Effect.fn("CustomerSnoozes.unsnooze")(function* (input: UnsnoozeCustomerInput) {
    const previous = yield* find(input.record).pipe(Effect.mapError(failed));
    if (Option.isNone(previous)) return;
    yield* remove(input.record).pipe(Effect.mapError(failed));
    // A snooze that already ended woke its conversations by itself.
    if (previous.value.until !== null && Date.parse(previous.value.until) > (yield* nowMs)) {
      yield* wakeThreads(previous.value, input.threadIds);
    }
  });

  return CustomerSnoozes.of({ list, snooze, unsnooze });
});

export const layer = Layer.effect(CustomerSnoozes, make);
