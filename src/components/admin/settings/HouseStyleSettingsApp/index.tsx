import {useEffect, useState} from "react";
import axios from "axios";

import {showToast} from "@/client/ToastUtils";
import AdminRadioGroup from "@/components/admin/shared/AdminRadioGroup";
import {Button} from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  HOUSE_STYLE_CONVENTION_LABELS,
  HOUSE_STYLE_DEFAULTS,
  HOUSE_STYLE_OPTIONS,
  type HouseStyle,
  type HouseStyleConvention,
} from "@/shared/HouseStyle";
import {ADMIN_URLS} from "@/shared/StringUtils";
import SettingsBase from "../SettingsBase";

export const HOUSE_STYLE_SUBMIT_KEY = "house-style";

const CONVENTION_DESCRIPTIONS: Record<HouseStyleConvention, string> = {
  dashStyle:
    "Only dashes used as punctuation are checked. Numeric ranges and compound words are left alone.",
  dateFormat:
    "Full dates with a month name, or an ISO date. Partial dates are left alone.",
  headingCapitalization:
    "Reports a heading without offering a rewrite; changing a heading's words needs judgement.",
  numberStyle:
    "One to nine in prose. Years, times, versions, and numbers inside dates are left alone.",
  quoteStyle:
    "Curly quotes are the default and the pre-publish checklist already reports straight quotes.",
  serialComma:
    "Only simple three-item lists are checked. The rule reports but never rewrites the list.",
  spellingVariant:
    "Checks the archive for the other variant's spelling. The dictionary used while typing is set under AI assistant.",
};

function valueOf(
  style: HouseStyle,
  convention: HouseStyleConvention,
): string {
  const value = style[convention];
  return value === null ? "" : value;
}

function optionsFor(convention: HouseStyleConvention) {
  const values = HOUSE_STYLE_OPTIONS[convention].map(({label, value}) => ({
    label,
    value: String(value),
  }));
  // Quote style always has a value; the others stay off until chosen.
  return convention === "quoteStyle"
    ? values
    : [{label: "Not set", value: ""}, ...values];
}

/**
 * House style settings. The page saves the whole typed configuration, but the
 * server treats an omitted key as "keep the saved value", so a later tab cannot
 * clear a convention it never rendered.
 */
export default function HouseStyleSettingsApp() {
  const [draft, setDraft] = useState<HouseStyle>(HOUSE_STYLE_DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const apply = (style: HouseStyle) => {
    setDraft(style);
    setLoaded(true);
  };

  useEffect(() => {
    axios.get<HouseStyle>(ADMIN_URLS.ajaxHouseStyleSettings())
      .then((response) => apply(response.data))
      .catch(() => setError("Could not load house style. Refresh to try again."));
  }, []);

  const setConvention = (
    convention: HouseStyleConvention,
    value: string,
  ) => {
    setDraft((previous) => ({
      ...previous,
      [convention]: value === "" ? null : value,
    }) as HouseStyle);
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await axios.patch<HouseStyle>(
        ADMIN_URLS.ajaxHouseStyleSettings(),
        draft,
      );
      apply(response.data);
      showToast("Updated!", "success");
    } catch (requestError: any) {
      showToast(
        requestError?.response?.data?.error ?? "Failed. Please try again.",
        "error",
        6000,
      );
    } finally {
      setSaving(false);
    }
  };

  const disabled = saving || !loaded;
  return (
    <SettingsBase
      currentType={HOUSE_STYLE_SUBMIT_KEY}
      description="Your mechanics, stored once and checked against every post. Rules are deterministic and make no network request. A convention stays off until you choose it."
      submitting={saving}
      title="House style"
    >
      {error && (
        <p className="mb-4 text-sm text-destructive" role="alert">{error}</p>
      )}
      <FieldSet>
        <FieldLegend variant="label">Conventions</FieldLegend>
        <div className="grid gap-5 md:grid-cols-2">
          {(
            [
              "spellingVariant",
              "quoteStyle",
              "dashStyle",
              "serialComma",
              "numberStyle",
              "headingCapitalization",
              "dateFormat",
            ] as const
          ).map((convention) => (
            <Field key={convention}>
              <FieldLabel>
                {HOUSE_STYLE_CONVENTION_LABELS[convention]}
              </FieldLabel>
              <AdminRadioGroup
                ariaLabel={HOUSE_STYLE_CONVENTION_LABELS[convention]}
                disabled={disabled}
                name={`house-style-${convention}`}
                onValueChange={(value) => setConvention(convention, value)}
                options={optionsFor(convention)}
                value={valueOf(draft, convention)}
              />
              <FieldDescription className="mt-2 text-xs">
                {CONVENTION_DESCRIPTIONS[convention]}
              </FieldDescription>
            </Field>
          ))}
        </div>
      </FieldSet>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button
          disabled={disabled}
          onClick={() => void save()}
          type="button"
        >
          {saving ? "Updating..." : "Update"}
        </Button>
      </div>
    </SettingsBase>
  );
}
