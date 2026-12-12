import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { createRecordEnvironmentAtoms } from "@t3tools/client-runtime/state/records";
import type { ScopedThreadRef, ThreadRecordKey } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { threadEnvironment } from "./threads";

export const recordEnvironment = createRecordEnvironmentAtoms(connectionAtomRuntime);

interface PendingRecordLink extends ThreadRecordKey {
  readonly title: string;
}

// In memory only: a play's draft that outlives a reload is sent without its record link.
const pendingByThread = new Map<string, ReadonlyArray<PendingRecordLink>>();

/** Records to link to a draft's thread once its first message creates it. */
export function setPendingRecordLinks(
  threadRef: ScopedThreadRef,
  records: ReadonlyArray<PendingRecordLink>,
) {
  pendingByThread.set(scopedThreadKey(threadRef), records);
}

export function linkPendingRecords(threadRef: ScopedThreadRef) {
  const key = scopedThreadKey(threadRef);
  const records = pendingByThread.get(key);
  if (records === undefined) return;
  pendingByThread.delete(key);
  for (const record of records) {
    void runAtomCommand(
      appAtomRegistry,
      threadEnvironment.linkRecord,
      {
        environmentId: threadRef.environmentId,
        input: {
          threadId: threadRef.threadId,
          source: record.source,
          host: record.host,
          entity: record.entity,
          id: record.id,
          title: record.title,
          linkedBy: "manual",
        },
      },
      { label: "link play record", reportFailure: true, reportDefect: true },
    );
  }
}
