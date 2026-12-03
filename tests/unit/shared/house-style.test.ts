import {describe, expect, it} from "vitest";

import {
  HOUSE_STYLE_DEFAULTS,
  normalizeHouseStyle,
  type HouseStyle,
} from "@/shared/HouseStyle";
import {
  occurrenceContext,
  type ChecklistFinding,
} from "@/shared/ChecklistFindings";
import {
  findHouseStyleViolations,
  type HouseStyleSource,
} from "@/shared/HouseStyleRules";

function style(overrides: Partial<HouseStyle> = {}): HouseStyle {
  return {...HOUSE_STYLE_DEFAULTS, ...overrides};
}

function source(overrides: Partial<HouseStyleSource> = {}): HouseStyleSource {
  return {
    body: "",
    headings: [],
    title: "",
    ...overrides,
  };
}

function violations(
  input: HouseStyleSource,
  overrides: Partial<HouseStyle> = {},
): ChecklistFinding[] {
  return findHouseStyleViolations(input, style(overrides));
}

function only(
  found: ChecklistFinding[],
  convention: ChecklistFinding["convention"],
): ChecklistFinding {
  const matching = found.filter((entry) => entry.convention === convention);
  expect(matching).toHaveLength(1);
  return matching[0]!;
}

describe("house style settings", () => {
  it("leaves every optional convention unset and keeps curly quotes as the default", () => {
    expect(HOUSE_STYLE_DEFAULTS).toEqual({
      dashStyle: null,
      dateFormat: null,
      headingCapitalization: null,
      numberStyle: null,
      quoteStyle: "curly",
      serialComma: null,
      spellingVariant: null,
    });
  });

  it("normalizes a partial save without inventing a convention", () => {
    expect(normalizeHouseStyle({})).toEqual(HOUSE_STYLE_DEFAULTS);
    expect(normalizeHouseStyle({
      dashStyle: "en",
      dateFormat: "uk",
      headingCapitalization: "sentence",
      numberStyle: "words",
      quoteStyle: "straight",
      serialComma: "always",
      spellingVariant: "uk",
    })).toEqual({
      dashStyle: "en",
      dateFormat: "uk",
      headingCapitalization: "sentence",
      numberStyle: "words",
      quoteStyle: "straight",
      serialComma: "always",
      spellingVariant: "uk",
    });
  });

  it("clears an optional convention when it is saved as null or empty", () => {
    expect(normalizeHouseStyle({
      dashStyle: null,
      dateFormat: "",
      serialComma: undefined,
    })).toEqual(HOUSE_STYLE_DEFAULTS);
  });

  it("rejects a value outside the enumerated settings", () => {
    for (const [key, value] of [
      ["quoteStyle", "smart"],
      ["dashStyle", "long"],
      ["serialComma", "sometimes"],
      ["numberStyle", "roman"],
      ["headingCapitalization", "uppercase"],
      ["dateFormat", "locale"],
      ["spellingVariant", "au"],
    ] as const) {
      expect(() => normalizeHouseStyle({[key]: value}))
        .toThrow(/Choose|not a house style/i);
    }
  });
});

describe("quote style rule", () => {
  it("reports a straight apostrophe and a straight quoted phrase for curly style", () => {
    const found = violations(source({body: `It's a "quote".`}));
    expect(found.map(({convention}) => convention))
      .toEqual(["quoteStyle", "quoteStyle"]);

    expect(found[0]?.field).toBe("description");
    expect(found[0]?.exceptionKey?.original).toBe("It's");
    expect(found[0]?.fix?.replacement).toBe("It’s");
    expect(found[1]?.field).toBe("description");
    expect(found[1]?.exceptionKey?.original).toBe('"quote"');
    expect(found[1]?.fix?.replacement).toBe("“quote”");
  });

  it("reports curly quotes when the convention asks for straight ones", () => {
    const found = violations(
      source({body: "It’s a “quote”."}),
      {quoteStyle: "straight"},
    );
    expect(found.map(({exceptionKey, fix}) =>
      [exceptionKey?.original, fix?.replacement]))
      .toEqual([
        ["It’s", "It's"],
        ["“quote”", '"quote"'],
      ]);
  });

  it("checks the title separately from the body", () => {
    const found = violations(source({
      body: "<p>Body.</p>",
      title: 'A "quoted" title',
    }));
    expect(found).toHaveLength(1);
    expect(found[0]?.field).toBe("title");
    expect(found[0]?.exceptionKey?.original).toBe('"quoted"');
    expect(found[0]?.fix?.replacement).toBe("“quoted”");
  });

  it("does not treat an inch mark or a lone quote as a safe fix", () => {
    expect(violations(source({body: 'A 5" screen and a lone " mark.'})))
      .toEqual([]);
  });

  it("gives otherwise identical occurrences different exception contexts", () => {
    const found = violations(source({body: 'It\'s here. Later, It\'s there.'}));
    expect(found).toHaveLength(2);
    expect(found[0]?.exceptionKey?.context).not.toBe(found[1]?.exceptionKey?.context);
  });

  it("builds a stable context key from the surrounding text", () => {
    const text = "Before “quote” after";
    expect(occurrenceContext(text, text.indexOf("“"), 7))
      .toBe("Before \u0000 after");
    expect(occurrenceContext(text, text.indexOf("“"), 7))
      .not.toBe(occurrenceContext("Other “quote” text", 6, 7));
  });
});

describe("dash style rule", () => {
  it("reports an en dash or spaced hyphen where em dashes are the convention", () => {
    for (const body of ["Wait – what.", "Wait - what."]) {
      const finding = only(violations(source({body}), {dashStyle: "em"}), "dashStyle");
      expect(finding.fix?.replacement).toBe(" — ");
      expect(finding.message).toContain("em dash");
    }
    expect(violations(source({body: "Wait — what."}), {dashStyle: "em"}))
      .toEqual([]);
  });

  it("reports the other dash characters for en and hyphen conventions", () => {
    expect(only(
      violations(source({body: "Wait — what."}), {dashStyle: "en"}),
      "dashStyle",
    ).fix?.replacement).toBe(" – ");
    expect(only(
      violations(source({body: "Wait — what."}), {dashStyle: "hyphen"}),
      "dashStyle",
    ).fix?.replacement).toBe(" - ");
  });

  it("leaves a numeric range alone even when it uses an en dash", () => {
    expect(violations(
      source({body: "The years 2020–2021 were quiet."}),
      {dashStyle: "em"},
    )).toEqual([]);
  });
});

describe("serial comma rule", () => {
  it("reports a three-item list without the comma when the convention always uses it", () => {
    const finding = only(
      violations(
        source({body: "I bought apples, oranges and pears."}),
        {serialComma: "always"},
      ),
      "serialComma",
    );
    expect(finding.exceptionKey?.original).toBe("apples, oranges and pears");
    expect(finding.fix?.replacement).toBeUndefined();
    expect(finding.message).toContain("serial comma");
  });

  it("reports a three-item list with a comma when the convention never uses it", () => {
    const finding = only(
      violations(
        source({body: "I bought apples, oranges, and pears."}),
        {serialComma: "never"},
      ),
      "serialComma",
    );
    expect(finding.exceptionKey?.original).toBe("apples, oranges, and pears");
    expect(finding.fix?.replacement).toBeUndefined();
  });

  it("does not guess about proper nouns or two-item lists", () => {
    expect(violations(
      source({body: "I met Paris, France and Rome."}),
      {serialComma: "always"},
    )).toEqual([]);
    expect(violations(
      source({body: "I bought apples and pears."}),
      {serialComma: "always"},
    )).toEqual([]);
  });
});

describe("number style rule", () => {
  it("reports a single digit that should be a word", () => {
    const finding = only(
      violations(source({body: "I have 3 cats."}), {numberStyle: "words"}),
      "numberStyle",
    );
    expect(finding.exceptionKey?.original).toBe("3");
    expect(finding.fix?.replacement).toBe("three");
    expect(violations(source({body: "I have three cats."}), {numberStyle: "words"}))
      .toEqual([]);
  });

  it("reports a small word that should be a digit, preserving capitalization", () => {
    expect(only(
      violations(source({body: "I have three cats."}), {numberStyle: "digits"}),
      "numberStyle",
    ).exceptionKey?.original).toBe("three");
    expect(only(
      violations(source({body: "I have three cats."}), {numberStyle: "digits"}),
      "numberStyle",
    ).fix?.replacement).toBe("3");
    expect(only(
      violations(source({body: "Three cats arrived."}), {numberStyle: "digits"}),
      "numberStyle",
    ).fix?.replacement).toBe("3");
  });

  it("does not rewrite a number inside a date, time, year, or version", () => {
    for (const body of [
      "Published 3 December 2026.",
      "The meeting is at 3:30.",
      "In 2026 we moved.",
      "Version 3 shipped.",
    ]) {
      expect(violations(source({body}), {numberStyle: "words"})).toEqual([]);
    }
  });
});

describe("heading capitalization rule", () => {
  it("reports a title-case heading that is not title case", () => {
    const finding = only(
      violations(
        source({headings: [{level: 2, text: "A quiet morning"}]}),
        {headingCapitalization: "title"},
      ),
      "headingCapitalization",
    );
    expect(finding.exceptionKey?.original).toBe("A quiet morning");
    expect(finding.fix?.replacement).toBeUndefined();
    expect(finding.message).toContain("title case");
  });

  it("accepts title case and small connecting words", () => {
    expect(violations(
      source({headings: [{level: 2, text: "A Quiet Morning in Paris"}]}),
      {headingCapitalization: "title"},
    )).toEqual([]);
  });

  it("reports a fully capitalized heading when sentence case is the convention", () => {
    expect(only(
      violations(
        source({headings: [{level: 2, text: "A Quiet Morning"}]}),
        {headingCapitalization: "sentence"},
      ),
      "headingCapitalization",
    ).message).toContain("sentence case");
    expect(violations(
      source({headings: [{level: 2, text: "A quiet morning in Paris"}]}),
      {headingCapitalization: "sentence"},
    )).toEqual([]);
  });
});

describe("date format rule", () => {
  it("rewrites a day-month-year date into month-day-year", () => {
    expect(only(
      violations(source({body: "Published 3 December 2026."}), {dateFormat: "us"}),
      "dateFormat",
    ).exceptionKey?.original).toBe("3 December 2026");
    expect(only(
      violations(source({body: "Published 3 December 2026."}), {dateFormat: "us"}),
      "dateFormat",
    ).fix?.replacement).toBe("December 3, 2026");
  });

  it("rewrites a month-day-year date into day-month-year", () => {
    expect(only(
      violations(source({body: "Published December 3, 2026."}), {dateFormat: "uk"}),
      "dateFormat",
    ).exceptionKey?.original).toBe("December 3, 2026");
    expect(only(
      violations(source({body: "Published December 3, 2026."}), {dateFormat: "uk"}),
      "dateFormat",
    ).fix?.replacement).toBe("3 December 2026");
  });

  it("rewrites any recognized date into ISO", () => {
    expect(only(
      violations(source({body: "Published 3 December 2026."}), {dateFormat: "iso"}),
      "dateFormat",
    ).fix?.replacement).toBe("2026-12-03");
    expect(only(
      violations(source({body: "Published 2026-12-03."}), {dateFormat: "us"}),
      "dateFormat",
    ).fix?.replacement).toBe("December 3, 2026");
  });

  it("leaves an already-correct date and a range alone", () => {
    expect(violations(
      source({body: "Published December 3, 2026."}),
      {dateFormat: "us"},
    )).toEqual([]);
    expect(violations(
      source({body: "Published 2020-2021."}),
      {dateFormat: "iso"},
    )).toEqual([]);
  });
});

describe("spelling variant rule", () => {
  it("reports a US spelling where UK spelling is the convention", () => {
    expect(only(
      violations(source({body: "The color is bright."}), {spellingVariant: "uk"}),
      "spellingVariant",
    ).exceptionKey?.original).toBe("color");
    expect(only(
      violations(source({body: "The color is bright."}), {spellingVariant: "uk"}),
      "spellingVariant",
    ).fix?.replacement).toBe("colour");
  });

  it("reports a UK spelling where US spelling is the convention", () => {
    expect(only(
      violations(source({body: "The colour is bright."}), {spellingVariant: "us"}),
      "spellingVariant",
    ).exceptionKey?.original).toBe("colour");
    expect(only(
      violations(source({body: "The colour is bright."}), {spellingVariant: "us"}),
      "spellingVariant",
    ).fix?.replacement).toBe("color");
  });

  it("preserves capitalization and does not match inside a longer word", () => {
    expect(only(
      violations(source({body: "Color matters."}), {spellingVariant: "uk"}),
      "spellingVariant",
    ).fix?.replacement).toBe("Colour");
    const found = violations(
      source({body: "A colorimeter measures color."}),
      {spellingVariant: "uk"},
    );
    expect(found.map(({exceptionKey}) => exceptionKey?.original)).toEqual(["color"]);
  });
});

describe("house style safety boundaries", () => {
  it("leaves a spelling variant inside quoted material alone", () => {
    expect(violations(
      source({body: 'He wrote, “the color is fine”, and moved on.'}),
      {spellingVariant: "uk"},
    ).filter(({convention}) => convention === "spellingVariant")).toEqual([]);
    expect(only(
      violations(
        source({body: 'He wrote, “the color is fine”, but the color here is mine.'}),
        {spellingVariant: "uk"},
      ),
      "spellingVariant",
    ).exceptionKey?.original).toBe("color");
  });

  it("does not treat a date inside a visible URL as prose", () => {
    expect(violations(
      source({body: "See https://example.com/2026-12-03/ for details."}),
      {dateFormat: "us"},
    )).toEqual([]);
  });
});

describe("convention scope", () => {
  it("applies mechanical conventions to the title as well as the body", () => {
    expect(only(
      violations(source({title: "3 Things I Learned"}), {numberStyle: "words"}),
      "numberStyle",
    )).toMatchObject({
      field: "title",
      fix: {replacement: "three"},
    });
  });

  it("leaves every non-quote convention alone inside quoted material", () => {
    const cases: Array<[Parameters<typeof violations>[1], string]> = [
      [{numberStyle: "words"}, "“I waited 3 days”"],
      [{dashStyle: "em"}, "“Wait – now”"],
      [{dateFormat: "uk"}, "“December 3, 2026”"],
      [{serialComma: "always"}, "“apples, oranges and pears”"],
      [{spellingVariant: "uk"}, "“the color is fine”"],
    ];
    for (const [overrides, body] of cases) {
      expect(violations(source({body}), overrides)).toEqual([]);
    }
  });

  it("does not rewrite a pronoun one or a partial date", () => {
    expect(violations(source({body: "One of the best."}), {
      numberStyle: "digits",
    })).toEqual([]);
    expect(violations(source({body: "On December 3 we left."}), {
      numberStyle: "words",
    })).toEqual([]);
  });

  it("leaves a spaced numeric range alone", () => {
    expect(violations(source({body: "The years 2020 – 2021 were quiet."}), {
      dashStyle: "em",
    })).toEqual([]);
    expect(violations(source({body: "Choose 3 - 5 items."}), {
      dashStyle: "em",
    })).toEqual([]);
  });

  it("scopes an exception to the field it was allowed on", () => {
    const found = findHouseStyleViolations(
      source({body: '"hi"', title: '"hi"'}),
      style(),
    );
    expect(found).toHaveLength(2);
    const bodyFinding = found.find(({field}) => field === "description")!;
    const remaining = findHouseStyleViolations(
      source({body: '"hi"', title: '"hi"'}),
      style(),
      [{
        context: bodyFinding.exceptionKey!.context,
        field: "description",
        original: bodyFinding.exceptionKey!.original,
        rule: bodyFinding.rule,
      }],
    );
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.field).toBe("title");
  });
});

describe("word variants that are valid in both dialects", () => {
  it("does not rewrite license, which is valid UK English as a verb", () => {
    expect(violations(source({body: "You may license the work."}), {
      spellingVariant: "uk",
    })).toEqual([]);
  });
});
