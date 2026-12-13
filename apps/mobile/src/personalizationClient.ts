export * from "./personalizationClientCore";
import { authClient } from "./authClient";
import { createPersonalizationClient } from "./personalizationClientCore";
export const personalizationClient = createPersonalizationClient(authClient);
