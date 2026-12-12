import {
  RecordReadError,
  type EnvironmentId,
  type RecordDetail,
  type RecordStageCategory,
  type ThreadRecordKey,
  type ThreadRecordLink,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT, useLocale } from "gt-react";
import { BuildingIcon, HandshakeIcon, UserIcon } from "lucide-react";

import { useEnvironmentQuery } from "~/state/query";
import { recordEnvironment } from "~/state/records";

const isRecordReadError = Schema.is(RecordReadError);

export const RECORD_STAGE_TONE: Record<RecordStageCategory, string> = {
  open: "text-foreground/80",
  won: "text-emerald-600 dark:text-emerald-300/90",
  lost: "text-red-600 dark:text-red-300/90",
};

export function recordKeyOf(link: ThreadRecordKey): ThreadRecordKey {
  return { source: link.source, host: link.host, entity: link.entity, id: link.id };
}

/** A linked record as people see it: its live title, stage and details, or why they can't load. */
export function useRecordPresentation(
  link: ThreadRecordKey & Pick<ThreadRecordLink, "title">,
  environmentId: EnvironmentId,
) {
  const gt = useGT();
  const locale = useLocale();
  const query = useEnvironmentQuery(
    recordEnvironment.detail({ environmentId, input: recordKeyOf(link) }),
  );
  const detail: RecordDetail | null = query.data;
  const failure = query.failure;

  const closeDate =
    detail?.closeDate === undefined
      ? undefined
      : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
          new Date(`${detail.closeDate}T00:00:00Z`),
        );
  const problem = !isRecordReadError(failure)
    ? null
    : failure.reason === "signed-out"
      ? gt`Sign in to Dynamics 365 in Settings to see its current state`
      : failure.reason === "not-found"
        ? gt`No longer found in Dynamics 365`
        : failure.reason === "no-connector"
          ? gt`Add the Dynamics 365 connector in Settings to see its current state`
          : gt`Couldn't reach Dynamics 365`;

  return {
    title: detail?.title ?? link.title,
    url:
      detail?.url ??
      `https://${link.host}/main.aspx?pagetype=entityrecord&etn=${link.entity}&id=${link.id}`,
    Icon:
      link.entity === "account"
        ? BuildingIcon
        : link.entity === "contact"
          ? UserIcon
          : HandshakeIcon,
    entityLabel:
      link.entity === "account"
        ? gt({ context: "CRM record type" })`Account`
        : link.entity === "contact"
          ? gt({ context: "CRM record type: a person" })`Contact`
          : gt({ context: "CRM record type: a potential sale" })`Opportunity`,
    stage: detail?.stage ?? null,
    problem,
    /** What the CRM says about the deal, for the customer card. */
    dealFacts: [
      detail?.stage?.name,
      closeDate === undefined ? undefined : gt`Closes ${{ date: closeDate }}`,
      detail?.amount,
    ].filter((part): part is string => part !== undefined),
    meta: [
      detail?.customer,
      detail?.email,
      detail?.owner,
      closeDate === undefined ? undefined : gt`Closes ${{ date: closeDate }}`,
      detail?.amount,
    ].filter((part): part is string => part !== undefined),
  };
}
