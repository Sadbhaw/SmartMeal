export type Credentials = { email: string; password: string; confirmation: string };

export function validateCredentials(fields: Credentials, registering: boolean) {
  if (!/^[^\s@]+@[^\s@]+$/.test(fields.email.trim())) return "Enter an email address, such as name@example.com.";
  if (!fields.password) return "Enter your password.";
  if (registering && fields.password.length < 8) return "Use at least 8 characters for your password.";
  if (registering && fields.confirmation !== fields.password) return "Passwords do not match.";
  return null;
}

export const authScreen = (sessionLoading: boolean, authenticated: boolean) =>
  sessionLoading ? "loading" : authenticated ? "main" : "form";

export function createAuthSubmission() {
  let pending = false;
  return async (fields: Credentials, authenticate: (email: string, password: string) => Promise<void>,
    onBusy: (busy: boolean) => void, onFailure: (fields: Credentials, message: string) => void) => {
    if (pending) return;
    pending = true;
    onBusy(true);
    try {
      await authenticate(fields.email.trim(), fields.password);
    } catch (error) {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      const message = status === 401 ? "Check your email and password and try again."
        : status === 409 ? "This email is already registered. Try logging in."
        : "Could not complete your request. Check your connection and try again.";
      onFailure({ email: fields.email, password: "", confirmation: "" }, message);
    } finally {
      pending = false;
      onBusy(false);
    }
  };
}
