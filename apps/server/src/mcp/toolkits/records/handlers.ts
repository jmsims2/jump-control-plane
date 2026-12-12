import { ThreadRecordKey, threadRecordKeysEqual, type ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as Orchestrator from "../../../orchestration-v2/Orchestrator.ts";
import * as ThreadRecordService from "../../../orchestration-v2/ThreadRecordService.ts";
import * as RecordService from "../../../record/RecordService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import {
  RecordInvalidIdError,
  RecordLinkFailedError,
  RecordsToolkit,
  type RecordTargetInput,
  RecordThreadNotFoundError,
  RecordThreadRequiredError,
} from "./tools.ts";

const decodeKey = Schema.decodeUnknownOption(ThreadRecordKey);

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const records = yield* RecordService.RecordService;
  const threadRecords = yield* ThreadRecordService.ThreadRecordService;

  const requireThread = Effect.fn("RecordsToolkit.requireThread")(function* (
    requested: ThreadId | undefined,
  ) {
    const scope = yield* McpInvocationContext.requireMcpCapability("records");
    const threadId = requested ?? scope.thread?.threadId;
    if (threadId === undefined) return yield* new RecordThreadRequiredError();
    const thread = yield* engine.getThreadShell(threadId).pipe(
      Effect.map(Option.fromNullishOr),
      Effect.mapError((cause) => new RecordLinkFailedError({ cause })),
    );
    if (Option.isNone(thread) || thread.value.deletedAt !== null) {
      return yield* new RecordThreadNotFoundError({ threadId });
    }
    return thread.value;
  });

  /** The record's key: the named org, or the only Dynamics connector's. */
  const resolveKey = Effect.fn("RecordsToolkit.resolveKey")(function* (input: RecordTargetInput) {
    const host = (input.host ?? (yield* records.defaultHost)).trim().toLowerCase();
    const key = decodeKey({
      source: "dynamics",
      host,
      entity: input.entity,
      id: input.id.toLowerCase(),
    });
    if (Option.isNone(key)) return yield* new RecordInvalidIdError({ id: input.id });
    return key.value;
  });

  const linkFailure = <E>(cause: Cause.Cause<E>) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause as Cause.Cause<never>)
      : Effect.fail(new RecordLinkFailedError({ cause }));

  const writesThread = <P extends { readonly threadId?: ThreadId | undefined }, A, E, R>(
    handle: (params: P) => Effect.Effect<A, E, R>,
  ) => McpToolAccess.writesThreads((params: P) => [params.threadId], handle);

  return {
    link_record: writesThread((input) =>
      Effect.gen(function* () {
        const thread = yield* requireThread(input.threadId);
        const key = yield* resolveKey(input);
        // Reading the record proves it exists and names it from Dynamics, not from the caller.
        const detail = yield* records.read(key);
        const { alreadyLinked } = yield* threadRecords
          .link({
            threadId: thread.id,
            key,
            title: detail.title,
            linkedBy: "agent",
            ...(input.nextStep === undefined ? {} : { nextStep: input.nextStep }),
            ...(input.facts === undefined ? {} : { facts: input.facts }),
          })
          .pipe(Effect.catchCause(linkFailure));
        return {
          entity: key.entity,
          id: key.id,
          host: key.host,
          title: detail.title,
          url: detail.url,
          alreadyLinked,
        };
      }),
    ),
    unlink_record: writesThread((input) =>
      Effect.gen(function* () {
        const thread = yield* requireThread(input.threadId);
        const key = yield* resolveKey(input);
        const linked = (thread.records ?? []).some((link) => threadRecordKeysEqual(link, key));
        const identity = { entity: key.entity, id: key.id, host: key.host };
        if (!linked) return { ...identity, wasLinked: false };
        const { wasLinked } = yield* threadRecords
          .unlink({ threadId: thread.id, key })
          .pipe(Effect.catchCause(linkFailure));
        return { ...identity, wasLinked };
      }),
    ),
    list_thread_records: McpToolAccess.reads((input) =>
      requireThread(input.threadId).pipe(
        Effect.map((thread) => ({
          records: (thread.records ?? []).map((link) => ({
            entity: link.entity,
            id: link.id,
            host: link.host,
            title: link.title,
            linkedBy: link.linkedBy,
          })),
        })),
      ),
    ),
  } satisfies McpToolAccess.Handlers<typeof RecordsToolkit.tools>;
});

export const layer = McpToolAccess.toLayer(RecordsToolkit, make);
