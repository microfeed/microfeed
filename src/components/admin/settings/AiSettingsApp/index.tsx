import {useEffect, useState} from "react";
import axios from "axios";

import {showToast} from "@/client/ToastUtils";
import AdminRadioGroup from "@/components/admin/shared/AdminRadioGroup";
import AdminSwitch from "@/components/admin/shared/AdminSwitch";
import {Button} from "@/components/ui/button";
import {Field, FieldDescription, FieldLabel, FieldLegend, FieldSet} from "@/components/ui/field";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {
  AI_DAILY_REQUEST_RESET_LABEL,
  AI_DEFAULT_BASE_URL,
  AI_DEFAULT_MODEL,
  AI_MAX_EXTRA_INSTRUCTIONS,
  AI_SPELLING_VARIANTS,
  AI_SPELLING_VARIANT_LABELS,
  AI_TASKS,
  AI_TASK_LABELS,
  aiTaskRequiresVisionModel,
  normalizePersonalWords,
  type AiSettingsView,
  type AiSpellingVariant,
  type AiTask,
  type AiTaskModels,
  type AiTaskState,
} from "@/shared/AiSettings";
import {ADMIN_URLS} from "@/shared/StringUtils";
import SettingsBase from "../SettingsBase";

export const AI_SUBMIT_KEY = "ai-assistant";

function errorMessage(error: any): string {
  return error?.response?.data?.error ?? "Failed. Please try again.";
}

function disabledTasksOf(view: AiSettingsView | undefined): AiTask[] {
  return (view?.taskAvailability ?? [])
    .filter((task) => !task.enabled)
    .map((task) => task.task);
}

/**
 * The sentence under a task switch. A pending toggle must not claim the
 * server has already stopped sending, so it says what will happen on Update.
 */
function taskStatusLabel(input: {
  budgetExhausted: boolean;
  enabled: boolean;
  savedEnabled: boolean;
  state: AiTaskState | undefined;
}): string | undefined {
  if (!input.enabled) {
    return input.savedEnabled
      ? "Save to apply."
      : "Switched off. No request is sent.";
  }
  if (!input.savedEnabled) return "Save to apply.";
  if (input.state?.status === "ready") {
    return input.budgetExhausted
      ? "Configuration ready; today's budget is used up."
      : "Ready.";
  }
  if (input.state?.status === "unavailable") return input.state.reason;
  return undefined;
}

export default function AiSettingsApp() {
  const [saved, setSaved] = useState<AiSettingsView>();
  const [baseUrl, setBaseUrl] = useState(AI_DEFAULT_BASE_URL);
  const [model, setModel] = useState(AI_DEFAULT_MODEL);
  const [instructions, setInstructions] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [personalWords, setPersonalWords] = useState<string[]>([]);
  const [personalWordDraft, setPersonalWordDraft] = useState("");
  const [spellingVariant, setSpellingVariant] =
    useState<AiSpellingVariant>("us");
  const [taskModels, setTaskModels] = useState<AiTaskModels>({});
  const [disabledTasks, setDisabledTasks] = useState<AiTask[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");

  const apply = (view: AiSettingsView) => {
    setSaved(view);
    setBaseUrl(view.baseUrl);
    setModel(view.model);
    setInstructions(view.extraInstructions);
    setApiKey("");
    setPersonalWords(view.personalWords);
    setPersonalWordDraft("");
    setSpellingVariant(view.spellingVariant);
    setTaskModels(view.taskModels ?? {});
    setDisabledTasks(disabledTasksOf(view));
  };

  const addPersonalWord = () => {
    try {
      setPersonalWords(normalizePersonalWords([
        ...personalWords,
        personalWordDraft,
      ]));
      setPersonalWordDraft("");
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "That is not a single word.",
        "error",
      );
    }
  };

  useEffect(() => {
    axios.get<AiSettingsView>(ADMIN_URLS.ajaxAiSettings())
      .then((response) => apply(response.data))
      .catch(() => setLoadError("Could not load AI settings. Refresh to try again."));
  }, []);

  const save = async (changes: Record<string, unknown>, message = "Updated!") => {
    setSaving(true);
    try {
      const response = await axios.patch<AiSettingsView>(ADMIN_URLS.ajaxAiSettings(), changes);
      apply(response.data);
      showToast(message, "success");
    } catch (error) {
      showToast(errorMessage(error), "error", 6000);
    } finally {
      setSaving(false);
    }
  };

  const disabled = saving || !saved;
  return (
    <SettingsBase
      currentType={AI_SUBMIT_KEY}
      description="Connect Ollama Cloud for SEO descriptions, grammar suggestions, and other AI writing help. Spelling is checked in your browser and never sent anywhere."
      submitForType={saving ? AI_SUBMIT_KEY : null}
      submitting={saving}
      title="AI assistant"
    >
      {loadError && <p role="alert" className="mb-4 text-sm text-destructive">{loadError}</p>}
      {saved && !saved.encryptionAvailable && <p role="alert" className="mb-4 text-sm text-destructive">
        This deployment has no encryption secret, so an API key cannot be stored safely.
      </p>}
      <div className="grid gap-5 md:grid-cols-2">
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="ai-api-key">API key</FieldLabel>
          <Input id="ai-api-key" type="password" autoComplete="off" spellCheck={false}
            value={apiKey} disabled={disabled}
            placeholder={saved?.apiKeyConfigured ? `Saved (${saved.apiKeyHint}) — type to replace` : "Paste your Ollama API key"}
            onChange={(event) => setApiKey(event.target.value)} />
          <FieldDescription className="text-xs">
            Create one at ollama.com/settings/keys. It is encrypted before it is stored and is never shown again
            or sent back to your browser.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="ai-base-url">Address</FieldLabel>
          <Input id="ai-base-url" type="url" value={baseUrl} disabled={disabled}
            onChange={(event) => setBaseUrl(event.target.value)} />
          <FieldDescription className="text-xs">Leave as {AI_DEFAULT_BASE_URL} for Ollama Cloud. Changing it requires re-entering the key.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="ai-model">Model</FieldLabel>
          <Input id="ai-model" value={model} disabled={disabled}
            onChange={(event) => setModel(event.target.value)} />
          <FieldDescription className="text-xs">Use the exact name from ollama.com/api/tags.</FieldDescription>
        </Field>
        <FieldSet className="md:col-span-2">
          <FieldLegend variant="label">Models per task (optional)</FieldLegend>
          <FieldDescription className="text-xs">
            Pin a task to a faster or stronger model. Leave a task blank to use
            the model above. Image descriptions need a model that can see an
            image, so that task must name its own.
          </FieldDescription>
          <div className="grid gap-4 md:grid-cols-2">
            {AI_TASKS.map((task) => (
              <Field key={task}>
                <FieldLabel htmlFor={`ai-task-model-${task}`}>
                  {AI_TASK_LABELS[task]}
                </FieldLabel>
                <Input
                  id={`ai-task-model-${task}`}
                  autoComplete="off"
                  disabled={disabled}
                  placeholder={aiTaskRequiresVisionModel(task)
                    ? "A vision-capable model"
                    : model || AI_DEFAULT_MODEL}
                  spellCheck={false}
                  value={taskModels[task] ?? ""}
                  onChange={(event) => setTaskModels({
                    ...taskModels,
                    [task]: event.target.value,
                  })}
                />
                {aiTaskRequiresVisionModel(task) && (
                  <FieldDescription className="text-xs">
                    Required. Image descriptions stay unavailable until this is
                    set.
                  </FieldDescription>
                )}
              </Field>
            ))}
          </div>
        </FieldSet>
        <FieldSet className="md:col-span-2">
          <FieldLegend variant="label">Budget and availability</FieldLegend>
          <FieldDescription className="text-xs">
            Each model request counts once against a daily limit.
            A cached result costs nothing. The count resets at {AI_DAILY_REQUEST_RESET_LABEL}.
          </FieldDescription>
          <p className="text-sm" role="status">
            {saved
              ? saved.budget.exhausted
                ? `Requests today: ${saved.budget.used} of ${saved.budget.limit} — used up.`
                : `Requests today: ${saved.budget.used} of ${saved.budget.limit} (${saved.budget.remaining} left).`
              : ""}
          </p>
          <ul className="grid gap-3">
            {AI_TASKS.map((task) => {
              const enabled = !disabledTasks.includes(task);
              const state = saved?.taskAvailability.find((entry) => entry.task === task);
              const status = taskStatusLabel({
                budgetExhausted: Boolean(saved?.budget.exhausted),
                enabled,
                savedEnabled: state?.enabled ?? true,
                state,
              });
              return (
                <li className="flex flex-wrap items-start justify-between gap-3" key={task}>
                  <div className="space-y-1">
                    <AdminSwitch
                      checked={enabled}
                      disabled={disabled}
                      label={AI_TASK_LABELS[task]}
                      onCheckedChange={(checked) =>
                        setDisabledTasks(checked
                          ? disabledTasks.filter((entry) => entry !== task)
                          : [...disabledTasks, task])}
                    />
                    {status && (
                      <p className="text-xs text-muted-foreground">{status}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </FieldSet>
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="ai-instructions">Extra instructions (optional)</FieldLabel>
          <Textarea id="ai-instructions" rows={3} value={instructions} disabled={disabled}
            maxLength={AI_MAX_EXTRA_INSTRUCTIONS}
            placeholder="For example: first person, calm tone, avoid jargon."
            onChange={(event) => setInstructions(event.target.value)} />
        </Field>
        <Field className="md:col-span-2 border-t pt-5">
          <FieldLabel>Proofreading</FieldLabel>
          <FieldDescription className="text-xs">
            Spelling runs in this browser against a bundled dictionary. Words
            you add here are accepted in every item.
          </FieldDescription>
          <div className="mt-3 max-w-md">
            <AdminRadioGroup
              disabled={disabled}
              label="Spelling variant"
              name="ai-spelling-variant"
              onValueChange={(value) =>
                setSpellingVariant(value as AiSpellingVariant)}
              options={AI_SPELLING_VARIANTS.map((variant) => ({
                label: AI_SPELLING_VARIANT_LABELS[variant],
                value: variant,
              }))}
              value={spellingVariant}
            />
          </div>
          <div className="mt-4 grid gap-2">
            <FieldLabel htmlFor="ai-personal-word">Personal dictionary</FieldLabel>
            <div className="flex max-w-md gap-2">
              <Input
                id="ai-personal-word"
                autoComplete="off"
                disabled={disabled}
                placeholder="Add a name, product, or jargon word"
                spellCheck={false}
                value={personalWordDraft}
                onChange={(event) => setPersonalWordDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  addPersonalWord();
                }}
              />
              <Button
                disabled={disabled || !personalWordDraft.trim()}
                onClick={addPersonalWord}
                type="button"
                variant="outline"
              >
                Add
              </Button>
            </div>
            {personalWords.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No personal words yet.
              </p>
            ) : (
              <ul className="flex max-w-2xl flex-wrap gap-2">
                {personalWords.map((word) => (
                  <li
                    className="flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-sm"
                    key={word.toLocaleLowerCase()}
                  >
                    <span>{word}</span>
                    <button
                      aria-label={`Remove ${word} from the dictionary`}
                      className="text-muted-foreground hover:text-destructive"
                      disabled={disabled}
                      onClick={() => setPersonalWords(
                        personalWords.filter((entry) => entry !== word),
                      )}
                      type="button"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button type="button" disabled={disabled} onClick={() => {
          const changes: Record<string, unknown> = {
            baseUrl, extraInstructions: instructions, model, personalWords,
            spellingVariant,
          };
          // Omitted unless edited, so a tab that loaded before an override was
          // saved cannot wipe it by updating an unrelated setting.
          if (AI_TASKS.some((task) =>
            (taskModels[task] ?? "") !== (saved?.taskModels?.[task] ?? ""))) {
            changes.taskModels = taskModels;
          }
          const savedDisabled = new Set(disabledTasksOf(saved));
          if (AI_TASKS.some((task) =>
            disabledTasks.includes(task) !== savedDisabled.has(task))) {
            changes.disabledTasks = disabledTasks;
          }
          if (apiKey) changes.apiKey = apiKey;
          save(changes);
        }}>{saving ? "Updating..." : "Update"}</Button>
        {saved?.apiKeyConfigured && <Button type="button" variant="outline" disabled={disabled}
          onClick={() => save({apiKey: ""}, "API key removed.")}>Remove key</Button>}
      </div>
    </SettingsBase>
  );
}
