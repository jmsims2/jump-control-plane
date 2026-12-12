import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { recordEnvironment } from "~/state/records";
import { useAtomCommand } from "~/state/use-atom-command";

import { toastManager } from "../ui/toast";
import { customerOf, type WorkItem } from "./accountsWorkspace.logic";

/** Sets a customer aside, with their conversations, and brings them back. */
export function useCustomerSnooze(item: WorkItem | null, environmentId: EnvironmentId | null) {
  const gt = useGT();
  const snoozeCommand = useAtomCommand(recordEnvironment.snooze);
  const unsnoozeCommand = useAtomCommand(recordEnvironment.unsnooze);
  const allowed =
    useAtomValue(recordEnvironment.snooze.permissionAtom(environmentId)) && item !== null;
  const targetOf = (customer: WorkItem) => ({
    record: customer.record,
    threadIds: customer.threads
      .filter((thread) => thread.environmentId === environmentId)
      .map((thread) => thread.threadId),
  });

  const unsnooze = async () => {
    if (item === null || environmentId === null) return;
    await unsnoozeCommand({ environmentId, input: targetOf(item) });
  };

  /** Null is done for now: until something new happens. */
  const snooze = async (until: string | null, whenLabel?: string) => {
    if (item === null || environmentId === null) return;
    const result = await snoozeCommand({ environmentId, input: { ...targetOf(item), until } });
    if (result._tag !== "Success") return;
    const customer = customerOf(item);
    toastManager.add({
      type: "success",
      title:
        until === null
          ? gt`${{ customer }} is done for now`
          : whenLabel === undefined
            ? gt`Snoozed ${{ customer }}`
            : gt`Snoozed ${{ customer }} until ${{ when: whenLabel }}`,
      actionProps: {
        children: gt({ context: "button: reverse what was just done" })`Undo`,
        onClick: () => void unsnooze(),
      },
    });
  };

  return {
    allowed,
    snooze,
    unsnooze,
  };
}

/** Opening a customer that came back acknowledges it, so it stops leading the list. */
export function useAcknowledgeCustomer(environmentId: EnvironmentId | null) {
  const unsnooze = useAtomCommand(recordEnvironment.unsnooze, { reportFailure: false });
  return (item: WorkItem) => {
    if (environmentId === null || item.snooze?.kind !== "back") return;
    const threadIds = item.threads
      .filter((thread) => thread.environmentId === environmentId)
      .map((thread) => thread.threadId);
    void unsnooze({ environmentId, input: { record: item.record, threadIds } });
  };
}
