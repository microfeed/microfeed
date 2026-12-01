import {type FormEvent, useEffect, useId, useState} from "react";
import {LoaderCircleIcon} from "lucide-react";

import AdminDialog from "@/components/admin/shared/AdminDialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";

interface Props {
  busy?: boolean;
  description?: string;
  initialValue: string;
  label: string;
  maxLength?: number;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  submitLabel: string;
  title: string;
  /** Returns the problem with a name, or null when it can be saved. */
  validate: (value: string) => string | null;
  /**
   * Saves the trimmed name. The caller closes the dialog with `onOpenChange`
   * after a successful save, so a failure leaves the field available to fix.
   */
  onSubmit: (value: string) => Promise<void>;
}

/**
 * Names a record in a dialog field instead of a blocking `window.prompt`, with
 * the same rule the server applies shown before the request is sent.
 */
export default function AdminNameDialog({
  busy = false,
  description,
  initialValue,
  label,
  maxLength,
  onOpenChange,
  open,
  submitLabel,
  title,
  validate,
  onSubmit,
}: Props) {
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setValue(initialValue);
    setError(null);
  }, [initialValue, open]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validate(value);
    if (problem) {
      setError(problem);
      return;
    }
    try {
      await onSubmit(value.trim());
    } catch (failure) {
      // Surface the failure next to the field so the name can be corrected.
      setError(
        failure instanceof Error ? failure.message : "That name could not be saved.",
      );
    }
  };

  return (
    <AdminDialog
      closeDisabled={busy}
      onOpenChange={onOpenChange}
      open={open}
      title={title}
    >
      <form className="grid gap-4 pt-1" onSubmit={(event) => void submit(event)}>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
        <div className="grid gap-2">
          <Label htmlFor={inputId}>{label}</Label>
          <Input
            aria-describedby={error ? errorId : undefined}
            aria-invalid={error ? true : undefined}
            autoFocus
            disabled={busy}
            id={inputId}
            maxLength={maxLength}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            value={value}
          />
          {error && (
            <p className="text-sm text-destructive" id={errorId} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            disabled={busy}
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button disabled={busy} type="submit">
            {busy && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
            {busy ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </AdminDialog>
  );
}
