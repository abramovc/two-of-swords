function isTechnicalApplicationReference(value: string | null | undefined) {
  if (!value) {
    return false;
  }

  const trimmedValue = value.trim();

  return (
    trimmedValue.startsWith("public-session:") ||
    trimmedValue.startsWith("application-start:") ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      trimmedValue,
    )
  );
}

export function getFriendlyApplicationReference(application: {
  id: string;
  externalReference: string | null;
}) {
  return application.externalReference &&
    !isTechnicalApplicationReference(application.externalReference)
    ? application.externalReference
    : `APP-${application.id.slice(0, 8)}`;
}
