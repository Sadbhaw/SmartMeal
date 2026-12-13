export * from "./profileClientCore";
import { authClient } from "./authClient";
import { createProfileClient } from "./profileClientCore";
export const profileClient = createProfileClient(authClient);
