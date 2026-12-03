import {useEffect, useState} from "react";

import type {AiSettingsView, AiTask, AiTaskState} from "@/shared/AiSettings";
import {ADMIN_URLS} from "@/shared/StringUtils";

/**
 * The task's readiness as Settings knows it, fetched once per mounted panel.
 * `undefined` means the state is not known yet or could not be read, so the
 * control stays usable: the request itself still explains a real failure.
 */
export function useAiTaskAvailability(task: AiTask): AiTaskState | undefined {
  const [state, setState] = useState<AiTaskState>();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(ADMIN_URLS.ajaxAiSettings(), {
          cache: "no-store",
          headers: {accept: "application/json"},
          signal: controller.signal,
        });
        if (!response.ok) return;
        const view = await response.json().catch(() => null) as
          | AiSettingsView
          | null;
        if (controller.signal.aborted) return;
        setState(
          view?.taskAvailability?.find((entry) => entry.task === task),
        );
      } catch {
        // Availability only refines the control. A failed status fetch must
        // not block an author from using a feature that may work; the model
        // request returns the authoritative explanation when it is refused.
      }
    })();
    return () => controller.abort();
  }, [task]);

  return state;
}
