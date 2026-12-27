import {useState, type FormEvent} from "react";
import {authClient} from "@/client/auth-client";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card";
import {Field, FieldError, FieldLabel} from "@/components/ui/field";
import {Input} from "@/components/ui/input";
import {adminBasePath, browserAdminPath} from "@/shared/AdminPath";
import {managementCommand} from "@/shared/ManagementCli";

export type Challenge = "verify" | "restore";

export function passwordChallenge(result: unknown): Challenge | null {
  const data = result as {twoFactorRedirect?: boolean; twoFactorMethods?: string[]} | null;
  if (!data?.twoFactorRedirect) return null;
  return data.twoFactorMethods?.length === 0 ? "restore" : "verify";
}

export function signInDestination(result: unknown, location: URL, adminPath: string): string {
  const fallback = adminBasePath(adminPath);
  const redirect = (result as {url?: unknown} | null)?.url;
  const requested = typeof redirect === "string" ? redirect : location.searchParams.get("redirect");
  if (!requested) return fallback;
  try {
    const url = new URL(requested, location.origin);
    if (url.origin === location.origin && url.pathname.startsWith(fallback)) {
      return `${url.pathname}${url.search}${url.hash}`;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function finishSignIn(result: unknown) {
  window.location.assign(signInDestination(result, new URL(window.location.href), browserAdminPath()));
}

export async function verifyFactor(code: string, recovery: boolean) {
  const result = recovery
    ? await authClient.twoFactor.verifyBackupCode({code: code.trim()})
    : await authClient.twoFactor.verifyTotp({code: code.trim()});
  if (result.error) {
    if (result.error.status === 429) throw new Error("Too many attempts. Try again later.");
    if (result.error.code === "INVALID_TWO_FACTOR_COOKIE") {
      throw new Error("This sign-in expired. Go back and sign in again.");
    }
    throw new Error(result.error.message || "Check the code and try again.");
  }
  return result.data;
}

export function CodeField({recovery, disabled = false, onToggle}: {
  recovery: boolean;
  disabled?: boolean;
  onToggle?: () => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="factor-code">{recovery ? "Recovery code" : "Authenticator code"}</FieldLabel>
      <Input
        autoCapitalize="none"
        autoComplete="one-time-code"
        autoFocus
        className="h-11 font-mono text-base tracking-wider md:text-base"
        disabled={disabled}
        id="factor-code"
        inputMode={recovery ? "text" : "numeric"}
        key={String(recovery)}
        maxLength={recovery ? 32 : 6}
        name="code"
        pattern={recovery ? undefined : "[0-9]{6}"}
        placeholder={recovery ? "xxxxx-xxxxx-xxxxx" : "000000"}
        required
        spellCheck={false}
      />
      {onToggle && (
        <Button className="h-auto self-start p-0" disabled={disabled} onClick={onToggle} type="button" variant="link">
          {recovery ? "Use an authenticator code" : "Use a recovery code"}
        </Button>
      )}
    </Field>
  );
}

export function TwoFactorChallenge({challenge, onBack}: {
  challenge: Challenge;
  onBack: () => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code"));
    setBusy(true);
    setError("");
    try {
      finishSignIn(await verifyFactor(code, recovery));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to verify this code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-admin-canvas px-5 py-12">
      <Card className="w-full max-w-lg gap-5 p-7 sm:p-9">
        <CardHeader className="p-0">
          <CardTitle><h1 className="text-2xl">Two-factor authentication</h1></CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 p-0">
          {challenge === "restore" ? (
            <div className="grid gap-3 text-sm">
              <p>This site has no local authenticator key. After restoring a backup, reset two-factor authentication on the restored instance before signing in with a password.</p>
              <code className="rounded-lg bg-muted p-3 break-words">{managementCommand("auth reset-2fa --instance <name>")}</code>
            </div>
          ) : (
            <form className="grid gap-5" onSubmit={submit}>
              <p className="text-sm text-muted-foreground">
                {recovery ? "Enter one of your saved recovery codes. Each code works once." :
                  "Enter the six-digit code from your authenticator app."}
              </p>
              <CodeField disabled={busy} onToggle={() => {setRecovery(!recovery); setError("");}} recovery={recovery} />
              {error && <FieldError role="alert">{error}</FieldError>}
              <Button disabled={busy} size="lg" type="submit">{busy ? "Verifying…" : "Verify and sign in"}</Button>
            </form>
          )}
          <Button disabled={busy} onClick={onBack} type="button" variant="outline">Back to sign in</Button>
        </CardContent>
      </Card>
    </main>
  );
}
