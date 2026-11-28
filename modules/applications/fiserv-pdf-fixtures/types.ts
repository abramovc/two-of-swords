import type {
  FiservPdfCanonicalValue,
  FiservPdfGenerationMode,
} from "@/modules/applications/fiserv-pdf-generation";

export type FiservPdfFixtureValues = Record<string, FiservPdfCanonicalValue>;

export type FiservPdfFixtureScenario = {
  id: string;
  label: string;
  description: string;
  mode: FiservPdfGenerationMode;
  overrides?: Readonly<FiservPdfFixtureValues>;
  expectedResult: "success" | "warning" | "blocking_failure";
  expectedWarnings: readonly string[];
  expectedBlockingFailure?: string;
  sections: readonly string[];
};

export type FiservPdfFixtureScenarioOption = Omit<
  FiservPdfFixtureScenario,
  "overrides"
>;
