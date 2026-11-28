export type FormNames = { internalName: string; publicTitle: string };
export type FormNameErrors = Partial<Record<keyof FormNames, string>>;
export type FormNamingState = FormNames & {
  id: string;
  slug: string | null;
  status: "draft" | "published" | "archived";
  revision: string;
};
export type FormNamingInput = FormNames & {
  id: string;
  intent: "first_publish" | "edit";
  expectedRevision: string;
};
export type FormNamingResult = {
  state?: FormNamingState;
  error?: string;
  errors?: FormNameErrors;
  reconciled?: boolean;
};

export function validateFormNames(names: FormNames): FormNameErrors {
  const errors: FormNameErrors = {};
  if (!names.internalName.trim())
    errors.internalName = "Internal form name is required.";
  if (!names.publicTitle.trim())
    errors.publicTitle = "Public form title is required.";
  return errors;
}

/** Preserve the existing 72-character readable base; never allocate a fake name. */
export function onlineFormSlugBase(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72)
    .replace(/-$/g, "");
}

export function onlineFormSlugCandidate(base: string, attempt: number) {
  return attempt === 1 ? base : `${base}-${attempt}`;
}
