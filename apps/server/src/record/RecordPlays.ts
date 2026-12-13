/**
 * Sales plays on a CRM record: one request about a customer, sent to that customer's
 * conversation or a new one. The record rides along as message context, so the user reads
 * the request and the agent also gets the record's ids.
 *
 * @module record/RecordPlays
 */
import {
  CommandId,
  isProviderAvailable,
  MessageId,
  type ModelSelection,
  type OrchestrationV2Actor,
  type OrchestrationV2CreationSource,
  type ProjectId,
  type RecordPlayId,
  RecordPlayError,
  type RecordPlayRequest,
  resolveProjectProviderInstanceEnabled,
  type RuntimeMode,
  type ServerProvider,
  type ServerSettings as ServerSettingsValue,
  type StartRecordPlayInput,
  type StartRecordPlayResult,
  type ThreadId,
} from "@t3tools/contracts";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadRecords from "../orchestration-v2/ThreadRecordService.ts";
import * as Project from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";

export interface StartRecordPlay extends StartRecordPlayInput {
  readonly createdBy: OrchestrationV2Actor;
  readonly creationSource: OrchestrationV2CreationSource;
}

export class RecordPlays extends Context.Service<
  RecordPlays,
  {
    readonly start: (
      input: StartRecordPlay,
    ) => Effect.Effect<StartRecordPlayResult, RecordPlayError>;
    /** The model and runtime mode a new conversation in the project starts with. */
    readonly launchDefaults: (
      projectId: ProjectId,
    ) => Effect.Effect<
      { readonly modelSelection: ModelSelection; readonly runtimeMode: RuntimeMode },
      RecordPlayError
    >;
  }
>()("t3/record/RecordPlays") {}

// Agent-facing text stays English (docs/internals/14_i18n.md). `customer` is a chip the user
// sees as the customer's name; the record's ids reach the agent through the message context.
const PLAY_ASKS: Record<RecordPlayId, (customer: string) => string> = {
  prep: (customer) =>
    `Prep me for a call with ${customer}: where the relationship stands, renewal risk, and three talking points. Use their season ticket plan, attendance and spend from Jump, and recent activity from Dynamics.`,
  renewal: (customer) =>
    `Build a renewal plan for ${customer}: churn risk and why, the offer to make (same seats, seat move, payment plan or upgrade), and the next three steps. Use Jump and Dynamics. Don't change anything in Jump without asking me.`,
  seats: (customer) =>
    `Find better seats for ${customer} next season: the top three options that fit their group, with price differences. If I pick one, stage a hold for me to approve.`,
  followUp: (customer) =>
    `Draft a short, personal follow-up email to ${customer} with one clear ask, based on our latest activity and their season ticket history. Don't send it.`,
  logCall: (customer) =>
    `Log my call with ${customer} in Dynamics, and update the opportunity's stage or close date if my notes call for it. Ask me for my notes first.`,
};

const PLAY_TITLES: Record<RecordPlayId, string> = {
  prep: "Call prep",
  renewal: "Renewal plan",
  seats: "Better seats",
  followUp: "Follow-up",
  logCall: "Call log",
};

function requestText(request: RecordPlayRequest, customer: string): string {
  switch (request.type) {
    case "play":
      return PLAY_ASKS[request.play](customer);
    case "question":
      return `About ${customer}: ${request.question.trim()}`;
    case "nextStep":
      return `Do the next step for ${customer}: ${request.step}`;
  }
}

const titleOf = (request: RecordPlayRequest, customer: string): string =>
  `${request.type === "play" ? PLAY_TITLES[request.play] : "Ask"} · ${customer}`.slice(0, 120);

/** The model a new thread starts with when the project names none: the first usable provider's default. */
function firstUsableModel(
  providers: ReadonlyArray<ServerProvider>,
  settings: ServerSettingsValue,
  projectId: ProjectId,
): ModelSelection | null {
  for (const provider of providers) {
    if (
      !provider.enabled ||
      !provider.installed ||
      provider.auth.status === "unauthenticated" ||
      !isProviderAvailable(provider) ||
      !resolveProjectProviderInstanceEnabled(settings, projectId, provider.instanceId)
    )
      continue;
    const model =
      provider.models.find((entry) => entry.isDefault && !entry.isCustom) ??
      provider.models.find((entry) => !entry.isCustom);
    if (model) return { instanceId: provider.instanceId, model: model.slug };
  }
  return null;
}

const failed = (cause: { readonly message: string }) =>
  new RecordPlayError({ reason: "failed", detail: cause.message });

const make = Effect.gen(function* () {
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const threadRecords = yield* ThreadRecords.ThreadRecordService;
  const projects = yield* Project.ProjectService;
  const registry = yield* ProviderRegistry.ProviderRegistry;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const random = yield* SecureRandom.SecureRandom;

  const uuid = random.uuidV4().pipe(Effect.orDie);

  const launchDefaults: RecordPlays["Service"]["launchDefaults"] = Effect.fn(
    "RecordPlays.launchDefaults",
  )(function* (projectId) {
    const project = yield* projects.getById(projectId).pipe(
      Effect.mapError(failed),
      Effect.flatMap(
        Option.match({
          onNone: () =>
            Effect.fail(new RecordPlayError({ reason: "not-found", detail: "No such project." })),
          onSome: Effect.succeed,
        }),
      ),
    );
    const settings = yield* serverSettings.getSettings.pipe(Effect.mapError(failed));
    const projectSettings = resolveProjectSettings(settings, project.id, project).settings;
    const providers = yield* registry.getProviders;
    const modelSelection =
      resolveNewThreadModelSelection({
        defaultSelection:
          projectSettings.defaultModelSelection ??
          firstUsableModel(providers, settings, project.id),
        fallbackSelection: projectSettings.fallbackModelSelection,
        providers,
        settings,
        projectId: project.id,
        now: DateTime.toEpochMillis(yield* DateTime.now),
      }).selection ?? null;
    if (modelSelection === null)
      return yield* new RecordPlayError({
        reason: "no-model",
        detail: "Set up a provider to start a conversation.",
      });
    return { modelSelection, runtimeMode: projectSettings.defaultRuntimeMode };
  });

  const start: RecordPlays["Service"]["start"] = Effect.fn("RecordPlays.start")(function* (input) {
    const { record, customer, request } = input;
    const contextId = toKindScopedComposerContextId("crm-record", `${record.host}/${record.id}`);
    const text = requestText(
      request,
      formatComposerContextReference({ kind: "crm-record", contextId, label: customer }),
    );
    const context = {
      version: 1 as const,
      records: [
        { version: 1 as const, kind: "crm-record" as const, contextId, label: customer, ...record },
      ],
    };
    const messageId = MessageId.make(`message:record-play:${yield* uuid}`);
    const commandId = CommandId.make(`server:record-play:${yield* uuid}`);
    const link = (threadId: ThreadId) =>
      threadRecords
        .link({
          threadId,
          key: { source: record.source, host: record.host, entity: record.entity, id: record.id },
          title: record.title,
          linkedBy: input.createdBy === "agent" ? "agent" : "manual",
        })
        .pipe(Effect.mapError(failed));

    if (input.threadId !== undefined) {
      yield* link(input.threadId);
      yield* threads
        .dispatch({
          type: "message.dispatch",
          commandId,
          threadId: input.threadId,
          messageId,
          text,
          context,
          attachments: [],
          dispatchMode: { type: "queue_after_active" },
          createdBy: input.createdBy,
          creationSource: input.creationSource,
        })
        .pipe(Effect.mapError(failed));
      return { threadId: input.threadId };
    }

    const { modelSelection, runtimeMode } = yield* launchDefaults(input.projectId);
    const launched = yield* launches
      .launch({
        commandId,
        projectId: input.projectId,
        title: titleOf(request, customer),
        titleRenamed: true,
        modelSelection,
        runtimeMode,
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: { messageId, text, attachments: [], context },
        createdBy: input.createdBy,
        creationSource: input.creationSource,
      })
      .pipe(Effect.mapError(failed));
    const threadId = launched.projection.thread.id;
    // The conversation already started, so a failed link must not report the play as failed.
    yield* link(threadId).pipe(
      Effect.catch((error) => Effect.logWarning("record-plays.link-failed", { threadId, error })),
    );
    return { threadId };
  });

  return RecordPlays.of({ start, launchDefaults });
});

export const layer = Layer.effect(RecordPlays, make);
