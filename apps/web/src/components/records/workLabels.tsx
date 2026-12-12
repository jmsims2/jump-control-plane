import { useGT } from "gt-react";

import type { ThreadAttention, WhyNow } from "./accountsWorkspace.logic";

export const ATTENTION_DOT: Record<ThreadAttention, string> = {
  approval: "bg-amber-500 dark:bg-amber-300/90",
  input: "bg-indigo-500 dark:bg-indigo-300/90",
  failed: "bg-red-500 dark:bg-red-300/90",
  result: "bg-emerald-500 dark:bg-emerald-300/90",
};

export function useAttentionLabel() {
  const gt = useGT();
  return (attention: ThreadAttention) =>
    attention === "approval"
      ? gt`Needs your approval`
      : attention === "input"
        ? gt`Needs your answer`
        : attention === "failed"
          ? gt`Stopped with an error`
          : gt`New result`;
}

export function useWhyNowLabel() {
  const gt = useGT();
  const attentionLabel = useAttentionLabel();
  return (why: WhyNow | null) =>
    why === null
      ? null
      : why.kind === "attention"
        ? attentionLabel(why.attention)
        : why.kind === "back"
          ? gt`Back on your list`
          : why.kind === "step"
            ? why.text
            : why.kind === "closes"
              ? why.days < 0
                ? gt`Renewal was due ${{ days: -why.days }} days ago`
                : why.days === 0
                  ? gt`Renewal closes today`
                  : why.days === 1
                    ? gt`Renewal closes tomorrow`
                    : gt`Renewal closes in ${{ days: why.days }} days`
              : gt`No contact in ${{ days: why.days }} days`;
}
