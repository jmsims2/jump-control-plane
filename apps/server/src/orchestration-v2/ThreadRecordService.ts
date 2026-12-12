/**
 * Business records linked to threads: the link and unlink commands the server's own surfaces
 * (MCP) go through. A link records the record's name when it was made; reading it gives the
 * live state.
 *
 * @module orchestration-v2/ThreadRecordService
 */
import {
  CommandId,
  threadRecordKeysEqual,
  type ThreadId,
  type ThreadRecordKey,
  type ThreadRecordLinkSource,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Orchestrator from "./Orchestrator.ts";

export interface LinkThreadRecordInput {
  readonly threadId: ThreadId;
  readonly key: ThreadRecordKey;
  readonly title: string;
  readonly linkedBy: ThreadRecordLinkSource;
}

export class ThreadRecordService extends Context.Service<
  ThreadRecordService,
  {
    /** Linking a linked record is a no-op. */
    readonly link: (
      input: LinkThreadRecordInput,
    ) => Effect.Effect<{ readonly alreadyLinked: boolean }, Orchestrator.OrchestratorV2Error>;
    readonly unlink: (input: {
      readonly threadId: ThreadId;
      readonly key: ThreadRecordKey;
    }) => Effect.Effect<{ readonly wasLinked: boolean }, Orchestrator.OrchestratorV2Error>;
  }
>()("t3/orchestration-v2/ThreadRecordService") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const random = yield* SecureRandom.SecureRandom;

  const commandId = (tag: string, threadId: ThreadId) =>
    random.uuidV4().pipe(
      Effect.orDie,
      Effect.map((uuid) => CommandId.make(`server:thread-record-${tag}:${threadId}:${uuid}`)),
    );

  const isLinked = (threadId: ThreadId, key: ThreadRecordKey) =>
    orchestrator
      .getThreadShell(threadId)
      .pipe(
        Effect.map(
          (thread) => thread?.records?.some((link) => threadRecordKeysEqual(link, key)) === true,
        ),
      );

  const link: ThreadRecordService["Service"]["link"] = Effect.fn("ThreadRecordService.link")(
    function* (input) {
      if (yield* isLinked(input.threadId, input.key)) return { alreadyLinked: true };
      yield* orchestrator.dispatch({
        type: "thread.record.link",
        commandId: yield* commandId("link", input.threadId),
        threadId: input.threadId,
        ...input.key,
        title: input.title,
        linkedBy: input.linkedBy,
      });
      return { alreadyLinked: false };
    },
  );

  const unlink: ThreadRecordService["Service"]["unlink"] = Effect.fn("ThreadRecordService.unlink")(
    function* (input) {
      if (!(yield* isLinked(input.threadId, input.key))) return { wasLinked: false };
      yield* orchestrator.dispatch({
        type: "thread.record.unlink",
        commandId: yield* commandId("unlink", input.threadId),
        threadId: input.threadId,
        ...input.key,
      });
      return { wasLinked: true };
    },
  );

  return ThreadRecordService.of({ link, unlink });
});

export const layer = Layer.effect(ThreadRecordService, make);
