import { WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type { Atom, AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createRecordEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const snoozes = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:records:snoozes",
    tag: WS_METHODS.recordsSnoozes,
    staleTimeMs: 30_000,
    // Other devices' snoozes arrive this way; reading them is a local query.
    refreshIntervalMs: 60_000,
  });
  const refreshSnoozes = (
    target: { readonly environmentId: Parameters<typeof snoozes>[0]["environmentId"] },
    registry: AtomRegistry.AtomRegistry,
  ) =>
    Effect.sync(() =>
      registry.refresh(snoozes({ environmentId: target.environmentId, input: {} })),
    );
  return {
    /** A linked record's live state from its CRM, reread at most once a minute. */
    detail: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:records:detail",
      tag: WS_METHODS.recordsDetail,
      staleTimeMs: 60_000,
    }),
    /** The open opportunities and accounts the signed-in user owns in the CRM. */
    owned: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:records:owned",
      tag: WS_METHODS.recordsOwned,
      staleTimeMs: 5 * 60_000,
    }),
    /** Sends a play about a record to its conversation, or starts one. */
    startPlay: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:records:start-play",
      tag: WS_METHODS.recordsStartPlay,
    }),
    /** Customers the rep set aside, including ones that have since woken. */
    snoozes,
    snooze: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:records:snooze",
      tag: WS_METHODS.recordsSnooze,
      onSettled: refreshSnoozes,
    }),
    unsnooze: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:records:unsnooze",
      tag: WS_METHODS.recordsUnsnooze,
      onSettled: refreshSnoozes,
    }),
  };
}
