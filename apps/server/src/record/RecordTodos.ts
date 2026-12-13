/**
 * The rep's to-do list for a day: the owned customers worth working, most pressing first, each
 * with the play that fits. It reads the same state as the web work rail (owned records, their
 * conversations and snoozes), so agents and the prep routine can plan the rep's day.
 *
 * @module record/RecordTodos
 */
import {
  type CustomerSnooze,
  type OrchestrationV2ThreadShell,
  type OwnedRecord,
  type RecordPlayId,
  type RecordTodo,
  type RecordTodoDay,
  type RecordTodoReason,
  type RecordTodosInput,
  type RecordReadError,
  type ThreadId,
  type ThreadRecordLink,
  threadRecordKeyOf,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as CustomerSnoozes from "./CustomerSnoozes.ts";
import * as RecordService from "./RecordService.ts";

const DAY_MS = 86_400_000;
/** Renewals closing within this window are due, as on the work rail. */
const DUE_WINDOW_DAYS = 45;
/** Customers untouched for this long are going quiet, as on the work rail. */
const QUIET_AFTER_DAYS = 14;
/** Work started this recently counts as already handled, so a second prep doesn't repeat it. */
const RECENT_WORK_MS = 18 * 60 * 60 * 1000;
const DEFAULT_LIMIT = 6;
const THREADS_PER_TODO = 5;

const REASON_ORDER: ReadonlyArray<RecordTodoReason> = ["returns", "nextStep", "closes", "quiet"];

const PLAY_FOR: Record<RecordTodoReason, RecordPlayId> = {
  returns: "prep",
  nextStep: "prep",
  closes: "renewal",
  quiet: "followUp",
};

export interface TodoThread {
  readonly id: ThreadId;
  readonly records: ReadonlyArray<ThreadRecordLink>;
  readonly updatedAt: number;
  /** When the latest request was made in it, the last time anyone started work there. */
  readonly lastRunAt: number | null;
  /** An agent is on it, or it waits on the rep (a question or an unread result). */
  readonly busy: boolean;
  /** Started by an agent, such as a prep run's play, and the rep hasn't written in it since. */
  readonly agentOnly: boolean;
  /** When the rep last wrote in it. */
  readonly repWroteAt: number | null;
}

/** The end of the requested day in `zone`, the server's own by default, as epoch ms. */
export function endOfDay(
  day: RecordTodoDay,
  now: number,
  zone: DateTime.TimeZone = DateTime.zoneMakeLocal(),
): number {
  const start = DateTime.startOf(DateTime.makeZonedUnsafe(now, { timeZone: zone }), "day");
  return DateTime.toEpochMillis(DateTime.add(start, { days: day === "tomorrow" ? 2 : 1 }));
}

const closeMs = (closeDate: string | undefined): number | null => {
  if (closeDate === undefined) return null;
  const ms = Date.parse(`${closeDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
};

interface Customer {
  /** The record a play is worked through: the open opportunity closing first, else the contact. */
  work: OwnedRecord;
  keys: Set<string>;
  email: string | undefined;
}

/** Owned records grouped under their customer, as the rail groups them. */
function customersOf(owned: ReadonlyArray<OwnedRecord>): Map<string, Customer> {
  const customers = new Map<string, Customer>();
  const groupOf = (record: OwnedRecord) =>
    `${record.host}\u0000${(record.entity === "opportunity" ? (record.detail.customerId ?? record.id) : record.id).toLowerCase()}`;
  for (const record of owned) {
    const group = groupOf(record);
    const current = customers.get(group);
    const email = record.entity === "contact" ? record.detail.email : undefined;
    if (current === undefined) {
      customers.set(group, { work: record, keys: new Set([threadRecordKeyOf(record)]), email });
      continue;
    }
    current.keys.add(threadRecordKeyOf(record));
    current.email ??= email;
    const better =
      record.entity === "opportunity" &&
      (current.work.entity !== "opportunity" ||
        (closeMs(record.detail.closeDate) ?? Infinity) <
          (closeMs(current.work.detail.closeDate) ?? Infinity));
    if (better) current.work = record;
  }
  return customers;
}

export function pickTodos(input: {
  readonly owned: ReadonlyArray<OwnedRecord>;
  readonly threads: ReadonlyArray<TodoThread>;
  readonly snoozes: ReadonlyArray<CustomerSnooze>;
  readonly day: RecordTodoDay;
  readonly limit?: number | undefined;
  readonly now: number;
  readonly zone?: DateTime.TimeZone;
}): ReadonlyArray<RecordTodo> {
  const { now } = input;
  const dayEnd = endOfDay(input.day, now, input.zone);
  const snoozes = new Map(input.snoozes.map((snooze) => [threadRecordKeyOf(snooze), snooze]));

  const todos: Array<RecordTodo & { readonly rank: readonly [number, number, number] }> = [];
  for (const customer of customersOf(input.owned).values()) {
    const threads = input.threads
      .filter((thread) => thread.records.some((link) => customer.keys.has(threadRecordKeyOf(link))))
      .toSorted((a, b) => b.updatedAt - a.updatedAt);
    if (threads.some((thread) => thread.busy)) continue;
    if (
      threads.some((thread) => thread.lastRunAt !== null && now - thread.lastRunAt < RECENT_WORK_MS)
    )
      continue;
    // Already prepped: an agent's play ran after the rep's last word and the CRM's last change,
    // so preparing again would repeat it. Something new from either brings them back.
    const preppedAt = Math.max(
      0,
      ...threads.flatMap((thread) =>
        thread.agentOnly && thread.lastRunAt !== null ? [thread.lastRunAt] : [],
      ),
    );
    const repAt = Math.max(0, ...threads.map((thread) => thread.repWroteAt ?? 0));
    const changedAt = customer.work.detail.modifiedAt
      ? Date.parse(customer.work.detail.modifiedAt)
      : 0;
    if (preppedAt > repAt && preppedAt >= (Number.isNaN(changedAt) ? 0 : changedAt)) continue;
    // Plays find the fan in Jump by the contact's email, so customers are contacts.
    if (customer.email === undefined) continue;

    const snooze = [...customer.keys]
      .map((key) => snoozes.get(key))
      .find((entry) => entry !== undefined);
    // Done for now stays off the list; the rail brings it back when something new happens.
    if (snooze !== undefined && snooze.until === null) continue;
    const snoozeEnd = snooze?.until == null ? null : Date.parse(snooze.until);
    if (snoozeEnd !== null && snoozeEnd > dayEnd) continue;

    let nextStep: { text: string; at: string } | null = null;
    for (const thread of threads) {
      for (const link of thread.records) {
        if (link.nextStep === undefined || !customer.keys.has(threadRecordKeyOf(link))) continue;
        const at = link.nextStepAt ?? link.linkedAt;
        if (nextStep === null || at > nextStep.at) nextStep = { text: link.nextStep, at };
      }
    }

    const { detail } = customer.work;
    const close = closeMs(detail.closeDate);
    const modified = detail.modifiedAt === undefined ? NaN : Date.parse(detail.modifiedAt);
    const lastActivity = Math.max(
      Number.isNaN(modified) ? 0 : modified,
      threads[0]?.updatedAt ?? 0,
    );
    const daysToClose = close === null ? null : Math.ceil((close - now) / DAY_MS);
    const quietDays = lastActivity === 0 ? null : Math.floor((now - lastActivity) / DAY_MS);

    const found: { reason: RecordTodoReason; why: string } | null =
      snoozeEnd !== null
        ? { reason: "returns", why: "Back from a snooze" }
        : nextStep !== null
          ? { reason: "nextStep", why: `Next step: ${nextStep.text}` }
          : close !== null && close - dayEnd <= DUE_WINDOW_DAYS * DAY_MS
            ? {
                reason: "closes",
                why:
                  daysToClose !== null && daysToClose < 0
                    ? `Renewal was due ${-daysToClose} days ago`
                    : `Renewal closes in ${daysToClose} days`,
              }
            : quietDays === null || quietDays >= QUIET_AFTER_DAYS
              ? {
                  reason: "quiet",
                  why: quietDays === null ? "No activity yet" : `Quiet for ${quietDays} days`,
                }
              : null;
    if (found === null) continue;

    const customerName = detail.customer ?? detail.title;
    todos.push({
      record: {
        source: customer.work.source,
        host: customer.work.host,
        entity: customer.work.entity,
        id: customer.work.id,
        title: detail.title,
      },
      customer: customerName,
      ...(customer.email === undefined ? {} : { email: customer.email }),
      reason: found.reason,
      why: found.why.slice(0, 200),
      suggestedPlay: PLAY_FOR[found.reason],
      ...(detail.closeDate === undefined ? {} : { closeDate: detail.closeDate }),
      ...(detail.amount === undefined ? {} : { amount: detail.amount }),
      ...(detail.stage === undefined ? {} : { stage: detail.stage.name }),
      ...(nextStep === null ? {} : { nextStep: nextStep.text }),
      ...(lastActivity === 0
        ? {}
        : { lastActivityAt: DateTime.formatIso(DateTime.makeUnsafe(lastActivity)) }),
      threadIds: threads.slice(0, THREADS_PER_TODO).map((thread) => thread.id),
      rank: [REASON_ORDER.indexOf(found.reason), close ?? Infinity, -(quietDays ?? Infinity)],
    });
  }

  return todos
    .toSorted((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2])
    .slice(0, input.limit ?? DEFAULT_LIMIT)
    .map(({ rank: _rank, ...todo }) => todo);
}

const millis = (value: DateTime.Utc | null | undefined) =>
  value == null ? null : DateTime.toEpochMillis(value);

function todoThreadOf(shell: OrchestrationV2ThreadShell): TodoThread {
  const completedAt = millis(shell.latestRunCompletedAt);
  const repWroteAt = millis(shell.latestUserAuthoredMessageAt);
  return {
    id: shell.id,
    records: shell.records ?? [],
    updatedAt: DateTime.toEpochMillis(shell.updatedAt),
    lastRunAt: millis(shell.latestRunRequestedAt) ?? millis(shell.latestRunStartedAt),
    busy:
      shell.activeRunId !== null ||
      shell.pendingRuntimeRequest !== null ||
      (completedAt !== null && completedAt > (millis(shell.lastVisitedAt) ?? 0)),
    agentOnly: shell.createdBy === "agent" && repWroteAt === null,
    repWroteAt,
  };
}

export class RecordTodos extends Context.Service<
  RecordTodos,
  {
    readonly list: (
      input: RecordTodosInput,
    ) => Effect.Effect<ReadonlyArray<RecordTodo>, RecordReadError>;
  }
>()("t3/record/RecordTodos") {}

const make = Effect.gen(function* () {
  const records = yield* RecordService.RecordService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const snoozes = yield* CustomerSnoozes.CustomerSnoozes;

  const list: RecordTodos["Service"]["list"] = Effect.fn("RecordTodos.list")(function* (input) {
    const owned = yield* records.owned;
    // A failed projection read is a server fault, not a CRM error the rep can act on.
    const read = yield* threads.readShellSnapshot({ location: "active" }).pipe(Effect.orDie);
    const snapshot = yield* read.pipe(Effect.orDie);
    const shells = snapshot.threads.filter(
      (shell) => shell.deletedAt === null && shell.archivedAt === null && shell.records?.length,
    );
    const snoozed = yield* snoozes.list.pipe(Effect.orElseSucceed(() => []));
    return pickTodos({
      owned,
      threads: shells.map(todoThreadOf),
      snoozes: snoozed,
      day: input.day,
      limit: input.limit,
      now: DateTime.toEpochMillis(yield* DateTime.now),
    });
  });

  return RecordTodos.of({ list });
});

export const layer = Layer.effect(RecordTodos, make);
