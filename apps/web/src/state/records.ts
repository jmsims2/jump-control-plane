import { createRecordEnvironmentAtoms } from "@t3tools/client-runtime/state/records";

import { connectionAtomRuntime } from "../connection/runtime";

export const recordEnvironment = createRecordEnvironmentAtoms(connectionAtomRuntime);
