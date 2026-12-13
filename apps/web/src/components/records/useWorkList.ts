import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { RecordReadError, type CustomerSnooze, type OwnedRecord } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { useNowMinute } from "~/hooks/useNowMinute";
import { useVisibleThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { recordEnvironment } from "~/state/records";
import { useUiStateStore } from "~/uiStateStore";

import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { buildRail, buildWorkList, type WorkShell } from "./accountsWorkspace.logic";

const isRecordReadError = Schema.is(RecordReadError);
const NO_OWNED: ReadonlyArray<OwnedRecord> = [];
const NO_SNOOZES: ReadonlyArray<CustomerSnooze> = [];

/** The user's work: customers from the CRM and their conversations, ranked for the rail and Today. */
export function useWorkList() {
  const environmentId = usePrimaryEnvironmentId();
  const shells = useVisibleThreadShells();
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  // The tick is a UTC minute, "2026-12-12T13:48".
  const now = Date.parse(`${useNowMinute()}Z`);
  const owned = useEnvironmentQuery(
    environmentId === null ? null : recordEnvironment.owned({ environmentId, input: {} }),
  );
  const snoozes = useEnvironmentQuery(
    environmentId === null ? null : recordEnvironment.snoozes({ environmentId, input: {} }),
  );
  const prepRoutine = useEnvironmentQuery(
    environmentId === null ? null : recordEnvironment.prepRoutine({ environmentId, input: {} }),
  );
  const briefThreadId = prepRoutine.data?.routine?.threadId ?? null;
  const lastVisitedAt = (shell: WorkShell) =>
    resolveThreadLastVisitedAt(
      shell.lastVisitedAt,
      localVisits[scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))],
    );
  const list = buildWorkList({
    owned: owned.data?.records ?? NO_OWNED,
    shells,
    lastVisitedAt,
    snoozes: snoozes.data?.snoozes ?? NO_SNOOZES,
    now,
  });
  return {
    environmentId,
    list,
    rail: buildRail({
      list,
      shells,
      lastVisitedAt,
      briefThreadIds: new Set(briefThreadId === null ? [] : [briefThreadId]),
    }),
    failure: isRecordReadError(owned.failure) ? owned.failure : null,
    loading: owned.data === null && owned.failure === null,
    now,
  };
}
