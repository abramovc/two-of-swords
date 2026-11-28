export type FullStandardSetupFlowSaveResult = {
  error: string | null;
  fieldErrors: Partial<
    Record<
      | "legalBusinessName"
      | "primaryOwnerFirstName"
      | "primaryOwnerLastName"
      | "primaryOwnerEmail",
      string
    >
  >;
  readiness: { ready: boolean } | null;
};

export type FullStandardSetupFlowResult =
  | {
      state: "setup_not_confirmed";
      setup: FullStandardSetupFlowSaveResult;
    }
  | {
      state: "link_available";
      url: string;
    }
  | {
      state: "link_unavailable";
    };

/**
 * Coordinates the two existing durable operations without coupling their
 * transactions. The callback marks the precise boundary where setup is
 * confirmed and link preparation becomes the active operator task.
 */
export async function runFullStandardSetupFlow<Input>(
  input: Input,
  dependencies: {
    saveSetup: (input: Input) => Promise<FullStandardSetupFlowSaveResult>;
    onSetupConfirmed: () => void;
    prepareLink: () => Promise<{ error: string | null; url: string | null }>;
  },
): Promise<FullStandardSetupFlowResult> {
  const setup = await dependencies.saveSetup(input);

  if (
    setup.error ||
    Object.keys(setup.fieldErrors).length > 0 ||
    setup.readiness?.ready !== true
  ) {
    return { state: "setup_not_confirmed", setup };
  }

  dependencies.onSetupConfirmed();

  try {
    const link = await dependencies.prepareLink();

    return link.url
      ? { state: "link_available", url: link.url }
      : { state: "link_unavailable" };
  } catch {
    return { state: "link_unavailable" };
  }
}
