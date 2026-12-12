import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, RecordPlayRequest, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";

import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { readThreadShell } from "~/state/entities";
import { recordEnvironment } from "~/state/records";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";

import { toastManager } from "../ui/toast";
import { customerOf, type WorkItem } from "./accountsWorkspace.logic";

/** Sends plays about a customer into `conversation`, or a new conversation it then opens. */
export function usePlayRunner(
  item: WorkItem,
  environmentId: EnvironmentId,
  conversation: ScopedThreadRef | null,
) {
  const gt = useGT();
  const navigate = useNavigate();
  const { defaultProjectRef } = useHandleNewThread();
  const startPlay = useAtomCommand(recordEnvironment.startPlay);
  const canPlay = useAtomValue(recordEnvironment.startPlay.permissionAtom(environmentId));
  const [sending, setSending] = useState(false);

  const run = async (request: RecordPlayRequest) => {
    if (sending) return false;
    const projectRef = conversation === null ? defaultProjectRef : readThreadShell(conversation);
    if (projectRef === null) {
      toastManager.add(
        conversation === null
          ? {
              type: "error",
              title: gt`Add a workspace first`,
              description: gt`Conversations need a workspace to start in.`,
            }
          : { type: "error", title: gt`Couldn't send that. Try again.` },
      );
      return false;
    }
    setSending(true);
    const result = await startPlay({
      environmentId: projectRef.environmentId,
      input: {
        record: item.record,
        customer: customerOf(item),
        request,
        projectId: projectRef.projectId,
        ...(conversation === null ? {} : { threadId: conversation.threadId }),
      },
    });
    setSending(false);
    if (result._tag === "Failure") return false;
    if (conversation === null) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(
          scopeThreadRef(projectRef.environmentId, result.value.threadId),
        ),
      });
    }
    return true;
  };

  return { run, busy: sending || !canPlay };
}
