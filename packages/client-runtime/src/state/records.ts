import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createRecordEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** A linked record's live state from its CRM, reread at most once a minute. */
    detail: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:records:detail",
      tag: WS_METHODS.recordsDetail,
      staleTimeMs: 60_000,
    }),
  };
}
