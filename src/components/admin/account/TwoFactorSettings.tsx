import {useState, type FormEvent} from "react";
import {QRCodeSVG} from "qrcode.react";
import {CopyIcon} from "lucide-react";
import {authClient} from "@/client/auth-client";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {Field, FieldError, FieldLabel} from "@/components/ui/field";
import {Input} from "@/components/ui/input";
import {CodeField, verifyFactor} from "../TwoFactorChallenge";

const actions = {
  setup: {
    title: "Set up authenticator",
    description: "Confirm your password to connect an authenticator app.",
    submit: "Continue",
  },
  replace: {
    title: "Change authenticator",
    description: "Your existing authenticator will work until you confirm the new one. You’ll receive new recovery codes.",
    submit: "Continue",
  },
  regenerate: {
    title: "Get new recovery codes",
    description: "These codes will replace all your saved recovery codes.",
    submit: "Replace codes",
  },
  disable: {
    title: "Turn off two-factor authentication",
    description: "Password sign-in will no longer require a code. Your current authenticator and recovery codes will stop working.",
    submit: "Turn off",
  },
};
type Action = keyof typeof actions;
type Setup = {setupId: string; uri: string};
type Result = Setup | {codes: string[]} | {disabled: true};

export function TwoFactorSettings({enabled, onChange}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [verify, setVerify] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  function close() {
    setAction(null);
    setSetup(null);
    setCodes([]);
    setVerify(false);
    setRecovery(false);
    setError("");
    setCopied(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    setError("");
    setBusy(true);
    try {
      if (verify) {
        await verifyFactor(code, recovery);
        setVerify(false);
      }
      const result = await authClient.$fetch<Result>(
        setup ? "/two-factor/confirm" : "/two-factor/manage",
        {
          method: "POST",
          body: setup ? {setupId: setup.setupId, code} : {action, password: form.get("password")},
        },
      );
      if (result.error) {
        if ("code" in result.error && result.error.code === "FACTOR_REQUIRED") {
          setVerify(true);
          return;
        }
        throw new Error(result.error.status === 429
          ? "Too many attempts. Try again later."
          : result.error.message || "Unable to update your authenticator.");
      }
      const data = result.data;
      if ("uri" in data) {
        setSetup(data);
      } else if ("codes" in data) {
        setSetup(null);
        setCodes(data.codes);
        onChange(true);
      } else if (data.disabled) {
        onChange(false);
        close();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update two-factor authentication.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setError("");
    } catch {
      setError("Select the codes and copy them manually.");
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium">{enabled ? "On" : "Off"}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {enabled ? "Every password sign-in requires a code." : "You can sign in with your password alone."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {enabled ? (
          <>
            <Button onClick={() => setAction("replace")} variant="outline">{actions.replace.title}</Button>
            <Button onClick={() => setAction("regenerate")} variant="outline">{actions.regenerate.title}</Button>
            <Button onClick={() => setAction("disable")} variant="destructive">Turn off</Button>
          </>
        ) : <Button onClick={() => setAction("setup")}>{actions.setup.title}</Button>}
      </div>
      <Dialog open={Boolean(action)} onOpenChange={open => {if (!open && !busy) close();}}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle className="pr-6 leading-snug">
              {codes.length ? "Save your recovery codes" : action && actions[action].title}
            </DialogTitle>
            <DialogDescription>
              {codes.length ? "Two-factor authentication is on. Store these codes somewhere safe and separate from your phone. Each works once. Previous recovery codes no longer work." :
                setup ? "Scan this QR code or enter the setup key in your authenticator app. Confirm within 10 minutes." :
                verify ? "Verify your identity with your current authenticator or a saved recovery code." :
                action && actions[action].description}
            </DialogDescription>
          </DialogHeader>
          {codes.length ? (
            <>
              <ul className="grid gap-2 rounded-lg bg-muted p-3 font-mono text-sm select-all min-[405px]:grid-cols-2">
                {codes.map(value => <li key={value}>{value}</li>)}
              </ul>
              {error && <FieldError role="alert">{error}</FieldError>}
              <DialogFooter>
                <Button onClick={() => void copyCodes()} variant="outline"><CopyIcon />{copied ? "Copied" : "Copy codes"}</Button>
                <Button onClick={close}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form className="grid gap-5" onSubmit={submit}>
              {setup ? (
                <>
                  <QRCodeSVG className="mx-auto max-w-full" marginSize={4} size={208} title="Authenticator setup QR code" value={setup.uri} />
                  <div className="grid gap-1">
                    <span className="font-medium">Setup key</span>
                    <code className="rounded-lg bg-muted p-2 break-all select-all">{new URL(setup.uri).searchParams.get("secret")}</code>
                  </div>
                  <CodeField disabled={busy} recovery={false} />
                </>
              ) : (
                <>
                  <Field>
                    <FieldLabel htmlFor="factor-password">Current password</FieldLabel>
                    <Input autoComplete="current-password" autoFocus disabled={busy} id="factor-password" maxLength={128} name="password" required type="password" />
                  </Field>
                  {verify && <CodeField disabled={busy} onToggle={() => {setRecovery(!recovery); setError("");}} recovery={recovery} />}
                </>
              )}
              {error && <FieldError role="alert">{error}</FieldError>}
              <DialogFooter>
                <Button disabled={busy} onClick={close} type="button" variant="outline">Cancel</Button>
                <Button disabled={busy} type="submit" variant={action === "disable" ? "destructive" : "default"}>
                  {busy ? "Checking…" : setup ? "Verify and enable" : action && actions[action].submit}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
