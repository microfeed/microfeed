import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {ChecklistFinding} from "@/shared/PrePublishChecklist";

import ChecklistFindingSummary from "./ChecklistFindingSummary";

interface Props {
  error?: string;
  findings: ChecklistFinding[];
  onCancel: () => void;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  recording: boolean;
}

/**
 * Confirms the author's explicit decision to publish despite blocking
 * findings. The dialog only reports what will be recorded; the editor records
 * the override and performs the status transition.
 */
export default function PublishOverrideDialog({
  error,
  findings,
  onCancel,
  onConfirm,
  onOpenChange,
  open,
  recording,
}: Props) {
  return (
    <Dialog
      onOpenChange={(next: boolean) => {
        if (!recording) onOpenChange(next);
      }}
      open={open}
    >
      <DialogContent
        className="max-h-[85vh] max-w-xl overflow-y-auto"
        showCloseButton={!recording}
      >
        <DialogHeader>
          <DialogTitle>Publish with blocking findings?</DialogTitle>
          <DialogDescription>
            All current findings will be recorded with this item and a
            timestamp, then the item will be saved as published.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid max-h-64 gap-2 overflow-y-auto">
          {findings.map((finding) => (
            <li
              className="rounded-[10px] border px-3 py-2"
              key={`${finding.rule}-${finding.field}`}
            >
              <ChecklistFindingSummary finding={finding} />
            </li>
          ))}
        </ul>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            disabled={recording}
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            Go back
          </Button>
          <Button disabled={recording} onClick={onConfirm} type="button">
            {recording ? "Recording…" : "Publish anyway"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
