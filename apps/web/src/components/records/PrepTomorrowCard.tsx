import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, RecordTodo } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useClientSettings } from "~/hooks/useSettings";
import { useEnvironmentQuery } from "~/state/query";
import { recordEnvironment } from "~/state/records";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatRelativeTimeLabel, formatTimeOfDay } from "~/timestampFormat";

import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import type { WhyNow } from "./accountsWorkspace.logic";
import { useWhyNowLabel } from "./workLabels";

const PREP_TIMES = ["15:00", "16:00", "17:00", "18:00", "19:00"];
const DEFAULT_PREP_TIME = "16:00";
const DAY_MS = 86_400_000;

function whyOf(todo: RecordTodo, now: number): WhyNow | null {
  switch (todo.reason) {
    case "returns":
      return { kind: "back" };
    case "nextStep":
      return todo.nextStep === undefined ? null : { kind: "step", text: todo.nextStep };
    case "closes": {
      const close = todo.closeDate === undefined ? NaN : Date.parse(todo.closeDate.slice(0, 10));
      return Number.isNaN(close)
        ? null
        : { kind: "closes", days: Math.ceil((close - now) / DAY_MS) };
    }
    case "quiet": {
      const last = todo.lastActivityAt === undefined ? NaN : Date.parse(todo.lastActivityAt);
      return Number.isNaN(last) ? null : { kind: "quiet", days: Math.floor((now - last) / DAY_MS) };
    }
  }
}

/** Tomorrow's to-do list, and the evening routine that preps it so the work waits in the morning. */
export function PrepTomorrowCard({
  environmentId,
  now,
}: {
  readonly environmentId: EnvironmentId;
  readonly now: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const whyNowLabel = useWhyNowLabel();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { defaultProjectRef } = useHandleNewThread();
  const routineQuery = useEnvironmentQuery(
    recordEnvironment.prepRoutine({ environmentId, input: {} }),
  );
  const todosQuery = useEnvironmentQuery(
    recordEnvironment.todos({ environmentId, input: { day: "tomorrow" } }),
  );
  const setRoutine = useAtomCommand(recordEnvironment.setPrepRoutine);
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow);
  const allowed = useAtomValue(recordEnvironment.setPrepRoutine.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);

  const routine = routineQuery.data?.routine ?? null;
  const todos = todosQuery.data?.todos ?? [];
  const enabled = routine?.enabled === true;
  const timeOfDay = routine?.timeOfDay ?? DEFAULT_PREP_TIME;

  const save = async (next: { enabled: boolean; timeOfDay: string }) => {
    if (defaultProjectRef === null) {
      toastManager.add({
        type: "error",
        title: gt`Add a workspace first`,
        description: gt`Conversations need a workspace to start in.`,
      });
      return null;
    }
    const result = await setRoutine({
      environmentId,
      input: { ...next, projectId: defaultProjectRef.projectId },
    });
    return result._tag === "Success" ? result.value.routine : null;
  };

  const act = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    await action().finally(() => setBusy(false));
  };

  const prepNow = () =>
    act(async () => {
      const target = routine ?? (await save({ enabled: false, timeOfDay }));
      if (target === null) return;
      const result = await runNow({ environmentId, input: { id: target.taskId } });
      routineQuery.refresh();
      todosQuery.refresh();
      if (result._tag === "Success") {
        toastManager.add({
          type: "success",
          title: gt`Prepping tomorrow's list`,
          description: gt`Each customer's work will wait for you under Waiting on you.`,
        });
      }
    });

  const openBrief = () => {
    if (routine?.threadId == null) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, routine.threadId)),
    });
  };

  const time = formatTimeOfDay(timeOfDay, timestampFormat);
  const status =
    routine?.lastRunStatus === "running"
      ? gt`Prepping now…`
      : routine?.lastRunStatus === "failed"
        ? gt`The last prep stopped with an error. Open the brief to see why.`
        : enabled
          ? routine?.lastRunAt
            ? gt`Preps at ${{ time }} the evening before each workday. Last prepped ${{ when: formatRelativeTimeLabel(routine.lastRunAt, now) }}.`
            : gt`Preps at ${{ time }} the evening before each workday.`
          : gt`Turn on to have these customers prepped the evening before each workday, so their work waits for you in the morning.`;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        <T context="heading: the customers to work on tomorrow">Tomorrow</T>
      </h2>
      <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-card/40 px-3 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Switch
              size="sm"
              checked={enabled}
              disabled={!allowed || busy}
              onCheckedChange={(checked) => void act(() => save({ enabled: checked, timeOfDay }))}
            />
            <T context="switch label: an agent preps tomorrow's customers each evening">
              Prep tomorrow's list automatically
            </T>
          </label>
          <Select
            value={timeOfDay}
            disabled={!allowed || busy}
            onValueChange={(value) => {
              if (value === null || value === timeOfDay) return;
              void act(() => save({ enabled, timeOfDay: value }));
            }}
          >
            <SelectTrigger aria-label={gt`Time to prep tomorrow's list`} size="xs" className="w-28">
              <SelectValue>{time}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {[...new Set([...PREP_TIMES, timeOfDay])].sort().map((option) => (
                <SelectItem key={option} value={option}>
                  {formatTimeOfDay(option, timestampFormat)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <div className="ms-auto flex items-center gap-1">
            {routine?.threadId != null ? (
              <Button size="xs" variant="ghost" onClick={openBrief}>
                <T context="button: open the conversation with the latest prep summary">
                  Open brief
                </T>
              </Button>
            ) : null}
            <Button
              size="xs"
              variant="outline"
              disabled={!allowed || busy || todos.length === 0}
              onClick={() => void prepNow()}
            >
              <T context="button: prep tomorrow's customers right now">Prep now</T>
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{status}</p>
        {todos.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {todos.map((todo) => {
              const reason = whyNowLabel(whyOf(todo, now));
              return (
                <li key={`${todo.record.entity}:${todo.record.id}`}>
                  <button
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/accounts",
                        search: {
                          customer: `${todo.record.entity}:${todo.record.id.toLowerCase()}`,
                        },
                      })
                    }
                    className="flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm text-foreground">{todo.customer}</span>
                      {reason !== null ? (
                        <span className="truncate text-xs text-muted-foreground">{reason}</span>
                      ) : null}
                    </span>
                    <ArrowRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : todosQuery.data !== null ? (
          <p className="text-sm text-muted-foreground">
            {routine?.lastRunAt != null ? (
              <T context="every customer on tomorrow's list has been prepped">
                Everyone on tomorrow's list is prepped. Their work waits under Waiting on you.
              </T>
            ) : (
              <T context="tomorrow's to-do list is empty">Nothing on your list for tomorrow yet.</T>
            )}
          </p>
        ) : null}
      </div>
    </section>
  );
}
