import type {ReactNode} from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props {
  /** Names the action instead of a generic "OK", e.g. "Delete category". */
  confirmLabel: string;
  description: ReactNode;
  /** Uses the destructive button treatment for irreversible actions. */
  destructive?: boolean;
  /** Runs as the dialog is dismissed. The caller owns failure reporting. */
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  title: string;
}

/**
 * In-app replacement for `window.confirm`. Dismissing before running the action
 * keeps the caller's busy state out from under a modal, which is what the
 * blocking prompt used to do.
 */
export default function AdminConfirmDialog({
  confirmLabel,
  description,
  destructive = true,
  onConfirm,
  onOpenChange,
  open,
  title,
}: Props) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
            variant={destructive ? "destructive" : "default"}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
