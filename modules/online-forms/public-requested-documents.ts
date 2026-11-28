export type PublicFormRequestedDocumentRequirement =
  | "requested"
  | "required";

export type PublicFormRequestedDocument = {
  requirementKey: string;
  label: string;
  helperText: string | null;
  requirement: PublicFormRequestedDocumentRequirement;
  requirementLabel: "Required" | "Optional";
  required: boolean;
};

export function getRequestedDocumentRequirementLabel(
  requirement: PublicFormRequestedDocumentRequirement,
) {
  switch (requirement) {
    case "required":
      return "Required";
    case "requested":
      return "Optional";
  }
}
