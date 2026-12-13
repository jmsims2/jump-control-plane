/**
 * The rep's evening routine: an ordinary scheduled task, under a fixed id, whose agent reads
 * tomorrow's to-dos (`list_todos`) and starts a play on each (`start_play`).
 *
 * @module record/PrepRoutine
 */
import {
  type PrepRoutine as PrepRoutineValue,
  PrepRoutineError,
  type PrepRoutineState,
  type ScheduledTask,
  ScheduledTaskId,
  type SetPrepRoutineInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ScheduledTasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as RecordPlays from "./RecordPlays.ts";

const PREP_ROUTINE_TASK_ID = ScheduledTaskId.make("scheduled-task:routine-prep-tomorrow");

/** Sunday to Thursday evenings, so each workday starts prepped. */
const WORKDAY_EVES = [0, 1, 2, 3, 4];

// Agent-facing text stays English (docs/internals/14_i18n.md).
const PROMPT = [
  "Prep my customers for tomorrow.",
  'Call list_todos with day "tomorrow". For each customer on it, call start_play with their record and the suggested play, unless the reason clearly calls for a different play.',
  "Don't change anything in Jump or Dynamics 365 yourself, and don't approve changes: the plays leave anything that needs a change for me to approve.",
  "Then reply with my brief for tomorrow: one line per customer saying why they're on the list and which play you started. If the list is empty, say so in one line.",
].join("\n\n");

const iso = (value: DateTime.Utc | string | null): string | null =>
  value === null ? null : typeof value === "string" ? value : DateTime.formatIso(value);

function stateOf(task: ScheduledTask | null): PrepRoutineState {
  if (task === null || task.schedule.type !== "fixed_time") return { routine: null };
  const routine: PrepRoutineValue = {
    taskId: task.id,
    enabled: task.enabled,
    timeOfDay: task.schedule.timeOfDay,
    nextRunAt: iso(task.nextRunAt),
    lastRunAt: iso(task.lastRunAt),
    lastRunStatus: task.lastRunStatus,
    threadId: task.threadId,
  };
  return { routine };
}

export class PrepRoutine extends Context.Service<
  PrepRoutine,
  {
    readonly get: Effect.Effect<PrepRoutineState, PrepRoutineError>;
    readonly set: (input: SetPrepRoutineInput) => Effect.Effect<PrepRoutineState, PrepRoutineError>;
  }
>()("t3/record/PrepRoutine") {}

const failed = (cause: { readonly message: string }) =>
  new PrepRoutineError({ reason: "failed", detail: cause.message || "The routine failed." });

const make = Effect.gen(function* () {
  const tasks = yield* ScheduledTasks.ScheduledTaskService;
  const plays = yield* RecordPlays.RecordPlays;

  const get = tasks
    .find(PREP_ROUTINE_TASK_ID)
    .pipe(Effect.map(stateOf), Effect.mapError(failed), Effect.withSpan("PrepRoutine.get"));

  const set: PrepRoutine["Service"]["set"] = Effect.fn("PrepRoutine.set")(function* (input) {
    const existing = yield* tasks.find(PREP_ROUTINE_TASK_ID).pipe(Effect.mapError(failed));
    // Keep a model the rep picked for the task in Settings; pick one only for a new project.
    const defaults =
      existing !== null && existing.projectId === input.projectId
        ? { modelSelection: existing.modelSelection, runtimeMode: existing.runtimeMode }
        : yield* plays
            .launchDefaults(input.projectId)
            .pipe(
              Effect.mapError((error) =>
                error.reason === "no-model"
                  ? new PrepRoutineError({ reason: "no-model", detail: error.detail })
                  : failed(error),
              ),
            );
    const { task } = yield* tasks
      .upsert({
        id: PREP_ROUTINE_TASK_ID,
        title: "Prep tomorrow",
        prompt: PROMPT,
        enabled: input.enabled,
        schedule: {
          type: "fixed_time",
          timeOfDay: input.timeOfDay,
          weekdays: WORKDAY_EVES,
          // A laptop closed at prep time preps when it wakes; tomorrow's list is still useful.
          catchUp: true,
        },
        projectId: input.projectId,
        threadMode: "fresh_session",
        workspaceStrategy: { type: "root" },
        modelSelection: defaults.modelSelection,
        runtimeMode: defaults.runtimeMode,
        interactionMode: "default",
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(Effect.mapError(failed));
    return stateOf(task);
  });

  return PrepRoutine.of({ get, set });
});

export const layer = Layer.effect(PrepRoutine, make);
