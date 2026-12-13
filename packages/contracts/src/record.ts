import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

/** Where a business record lives. Only Dynamics 365 (Dataverse) for now. */
export const RecordSourceKind = Schema.Literals(["dynamics"]);
export type RecordSourceKind = typeof RecordSourceKind.Type;

/** The record types a thread can link to. */
export const RecordEntity = Schema.Literals(["account", "contact", "opportunity"]);
export type RecordEntity = typeof RecordEntity.Type;

const RecordGuid = TrimmedNonEmptyString.check(
  Schema.isPattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
);

/** Identity of a record as a thread link sees it. `host` is the source's own host, lowercased. */
export const ThreadRecordKey = Schema.Struct({
  source: RecordSourceKind,
  host: TrimmedNonEmptyString,
  entity: RecordEntity,
  id: RecordGuid,
});
export type ThreadRecordKey = typeof ThreadRecordKey.Type;

export const ThreadRecordLinkSource = Schema.Literals(["manual", "agent"]);
export type ThreadRecordLinkSource = typeof ThreadRecordLinkSource.Type;

/**
 * Something the agent learned about a record's customer in a system other than the CRM, such as
 * seats or attendance from Jump. It is as of when the agent reported it, not live.
 */
export const RecordFact = Schema.Struct({
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  value: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  /** The system it came from, such as "Jump" or "Snowflake". */
  source: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
});
export type RecordFact = typeof RecordFact.Type;

export const RecordFacts = Schema.Array(RecordFact).check(Schema.isMaxLength(6));

export const ThreadRecordLink = Schema.Struct({
  ...ThreadRecordKey.fields,
  /** As the source named the record when it was linked; reading it gives the live state. */
  title: TrimmedNonEmptyString,
  linkedBy: ThreadRecordLinkSource,
  linkedAt: IsoDateTime,
  /** What the thread says happens next with this record, such as "Call Dana Tuesday about seats". */
  nextStep: Schema.optional(TrimmedNonEmptyString),
  nextStepAt: Schema.optional(IsoDateTime),
  facts: Schema.optional(RecordFacts),
  factsAt: Schema.optional(IsoDateTime),
});
export type ThreadRecordLink = typeof ThreadRecordLink.Type;

export function threadRecordKeyOf(key: ThreadRecordKey): string {
  return `${key.source}\u0000${key.host.trim().toLowerCase()}\u0000${key.entity}\u0000${key.id.trim().toLowerCase()}`;
}

export function recordFactsEqual(
  left: ReadonlyArray<RecordFact>,
  right: ReadonlyArray<RecordFact> | undefined,
): boolean {
  return (
    right !== undefined &&
    left.length === right.length &&
    left.every(
      (fact, index) =>
        fact.label === right[index]?.label &&
        fact.value === right[index]?.value &&
        fact.source === right[index]?.source,
    )
  );
}

export function threadRecordKeysEqual(left: ThreadRecordKey, right: ThreadRecordKey): boolean {
  return threadRecordKeyOf(left) === threadRecordKeyOf(right);
}

export const RecordStageCategory = Schema.Literals(["open", "won", "lost"]);
export type RecordStageCategory = typeof RecordStageCategory.Type;

/** A record's live state, with every value already formatted the way the source shows it. */
export const RecordDetail = Schema.Struct({
  title: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
  owner: Schema.optional(TrimmedNonEmptyString),
  /** The source's name for the stage, such as "2-Develop", and the category it belongs to. */
  stage: Schema.optional(
    Schema.Struct({ name: TrimmedNonEmptyString, category: RecordStageCategory }),
  ),
  /** An opportunity's estimated close date, as an ISO date. */
  closeDate: Schema.optional(TrimmedNonEmptyString),
  amount: Schema.optional(TrimmedNonEmptyString),
  /** The customer an opportunity is for: a contact or an account. */
  customer: Schema.optional(TrimmedNonEmptyString),
  /** That customer's id, so an opportunity can be shown under its customer. */
  customerId: Schema.optional(TrimmedNonEmptyString),
  /** A contact's email, which is how the customer is found in other systems such as Jump. */
  email: Schema.optional(TrimmedNonEmptyString),
  /** When the record last changed in the source, as an ISO time. */
  modifiedAt: Schema.optional(TrimmedNonEmptyString),
});
export type RecordDetail = typeof RecordDetail.Type;

/** A record the signed-in user owns, with its live state. */
export const OwnedRecord = Schema.Struct({
  ...ThreadRecordKey.fields,
  detail: RecordDetail,
});
export type OwnedRecord = typeof OwnedRecord.Type;

/** The open opportunities and contacts the signed-in user owns in each connected CRM. */
export const OwnedRecords = Schema.Struct({
  records: Schema.Array(OwnedRecord),
});
export type OwnedRecords = typeof OwnedRecords.Type;

export const RecordReadReason = Schema.Literals([
  "no-connector",
  "signed-out",
  "not-found",
  "unreachable",
]);
export type RecordReadReason = typeof RecordReadReason.Type;

export class RecordReadError extends Schema.TaggedError<RecordReadError>()("RecordReadError", {
  reason: RecordReadReason,
  detail: TrimmedNonEmptyString,
}) {
  override get message(): string {
    return this.detail;
  }
}

/** The sales plays a rep starts on a customer in one click. */
export const RecordPlayId = Schema.Literals(["prep", "renewal", "seats", "followUp", "logCall"]);
export type RecordPlayId = typeof RecordPlayId.Type;

/** What the rep asks for: a play, their own question, or the next step a conversation left. */
export const RecordPlayRequest = Schema.Union([
  Schema.Struct({ type: Schema.Literal("play"), play: RecordPlayId }),
  Schema.Struct({
    type: Schema.Literal("question"),
    question: TrimmedNonEmptyString.check(Schema.isMaxLength(4_000)),
  }),
  Schema.Struct({ type: Schema.Literal("nextStep"), step: TrimmedNonEmptyString }),
]);
export type RecordPlayRequest = typeof RecordPlayRequest.Type;

export const StartRecordPlayInput = Schema.Struct({
  record: Schema.Struct({ ...ThreadRecordKey.fields, title: TrimmedNonEmptyString }),
  /** The customer's name, as the rep sees it. */
  customer: TrimmedNonEmptyString,
  request: RecordPlayRequest,
  /** Sends into this conversation; without it, a new conversation starts in `projectId`. */
  threadId: Schema.optional(ThreadId),
  projectId: ProjectId,
});
export type StartRecordPlayInput = typeof StartRecordPlayInput.Type;

export const StartRecordPlayResult = Schema.Struct({ threadId: ThreadId });
export type StartRecordPlayResult = typeof StartRecordPlayResult.Type;

export const RecordPlayErrorReason = Schema.Literals(["no-model", "not-found", "failed"]);
export type RecordPlayErrorReason = typeof RecordPlayErrorReason.Type;

export class RecordPlayError extends Schema.TaggedError<RecordPlayError>()("RecordPlayError", {
  reason: RecordPlayErrorReason,
  detail: TrimmedNonEmptyString,
}) {
  override get message(): string {
    return this.detail;
  }
}

/**
 * A customer the rep set aside, keyed by the record their row is worked through. With `until`
 * it wakes then; without, it wakes on something new: a CRM change, the close date coming due,
 * or new work in a conversation. Work that needs the rep always shows, snoozed or not.
 */
export const CustomerSnooze = Schema.Struct({
  ...ThreadRecordKey.fields,
  until: Schema.NullOr(IsoDateTime),
  snoozedAt: IsoDateTime,
});
export type CustomerSnooze = typeof CustomerSnooze.Type;

export const CustomerSnoozes = Schema.Struct({ snoozes: Schema.Array(CustomerSnooze) });
export type CustomerSnoozes = typeof CustomerSnoozes.Type;

const CustomerThreadIds = Schema.Array(ThreadId).check(Schema.isMaxLength(50));

export const SnoozeCustomerInput = Schema.Struct({
  record: ThreadRecordKey,
  /** Null means done for now: until something new happens. */
  until: Schema.NullOr(IsoDateTime),
  /** The customer's conversations, snoozed with a timed snooze and woken with it. */
  threadIds: CustomerThreadIds,
});
export type SnoozeCustomerInput = typeof SnoozeCustomerInput.Type;

export const UnsnoozeCustomerInput = Schema.Struct({
  record: ThreadRecordKey,
  threadIds: CustomerThreadIds,
});
export type UnsnoozeCustomerInput = typeof UnsnoozeCustomerInput.Type;

export class CustomerSnoozeError extends Schema.TaggedError<CustomerSnoozeError>()(
  "CustomerSnoozeError",
  { reason: Schema.Literals(["past", "failed"]), detail: TrimmedNonEmptyString },
) {
  override get message(): string {
    return this.detail;
  }
}

/** The day a to-do list is for, in the server's time zone. */
export const RecordTodoDay = Schema.Literals(["today", "tomorrow"]);
export type RecordTodoDay = typeof RecordTodoDay.Type;

/**
 * Why a customer is on the list, most pressing first: a snooze ends, a conversation left a next
 * step, the renewal closes soon, or nobody has touched them in a while.
 */
export const RecordTodoReason = Schema.Literals(["returns", "nextStep", "closes", "quiet"]);
export type RecordTodoReason = typeof RecordTodoReason.Type;

/** A customer to work on a given day, with the record a play on them is worked through. */
export const RecordTodo = Schema.Struct({
  record: Schema.Struct({ ...ThreadRecordKey.fields, title: TrimmedNonEmptyString }),
  customer: TrimmedNonEmptyString,
  email: Schema.optional(TrimmedNonEmptyString),
  reason: RecordTodoReason,
  /** The reason in words, such as "Renewal closes in 12 days". */
  why: TrimmedNonEmptyString,
  suggestedPlay: RecordPlayId,
  closeDate: Schema.optional(TrimmedNonEmptyString),
  amount: Schema.optional(TrimmedNonEmptyString),
  stage: Schema.optional(TrimmedNonEmptyString),
  nextStep: Schema.optional(TrimmedNonEmptyString),
  lastActivityAt: Schema.optional(IsoDateTime),
  /** The customer's open conversations, newest first. */
  threadIds: Schema.Array(ThreadId),
});
export type RecordTodo = typeof RecordTodo.Type;

export const RecordTodosInput = Schema.Struct({
  day: RecordTodoDay,
  limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
});
export type RecordTodosInput = typeof RecordTodosInput.Type;

export const RecordTodos = Schema.Struct({ todos: Schema.Array(RecordTodo) });
export type RecordTodos = typeof RecordTodos.Type;

/**
 * The rep's evening routine: a scheduled task that preps tomorrow's to-do list by starting a
 * play on each customer, so the work waits for them in the morning.
 */
export const PrepRoutine = Schema.Struct({
  taskId: ScheduledTaskId,
  enabled: Schema.Boolean,
  timeOfDay: TrimmedNonEmptyString,
  nextRunAt: Schema.NullOr(IsoDateTime),
  lastRunAt: Schema.NullOr(IsoDateTime),
  lastRunStatus: Schema.Literals(["never", "running", "succeeded", "failed"]),
  /** The conversation each run writes its brief to, once it has run. */
  threadId: Schema.NullOr(ThreadId),
});
export type PrepRoutine = typeof PrepRoutine.Type;

/** Null until the rep turns the routine on for the first time. */
export const PrepRoutineState = Schema.Struct({ routine: Schema.NullOr(PrepRoutine) });
export type PrepRoutineState = typeof PrepRoutineState.Type;

export const SetPrepRoutineInput = Schema.Struct({
  enabled: Schema.Boolean,
  timeOfDay: TrimmedNonEmptyString.check(Schema.isPattern(/^([01]?\d|2[0-3]):([0-5]\d)$/)),
  /** Where the routine's conversations and plays start. */
  projectId: ProjectId,
});
export type SetPrepRoutineInput = typeof SetPrepRoutineInput.Type;

export class PrepRoutineError extends Schema.TaggedError<PrepRoutineError>()("PrepRoutineError", {
  reason: Schema.Literals(["no-model", "failed"]),
  detail: TrimmedNonEmptyString,
}) {
  override get message(): string {
    return this.detail;
  }
}
