/**
 * Stable identity for the current canonical Fiserv mapping implementation.
 * The checksum is fingerprint(FISERV_PDF_MAPPING_ENTRIES) using the repository
 * stable JSON fingerprint algorithm. Any material mapping change must rotate
 * the version and checksum together.
 */
export const FISERV_PDF_MAPPING_IDENTITY = {
  mappingId: "fiserv-citizens-mpa-canonical-mapping",
  mappingVersion: "v3",
  checksumSha256:
    "012b9a2c5d8b9d4395963a20c28d2122dd1ba1f01d3bf9fc36fa47496d4e899c",
  entryCount: 112,
  fingerprintProvenance: "fingerprint(FISERV_PDF_MAPPING_ENTRIES)",
} as const;

export function hasCurrentFiservPdfMappingIdentity({
  mappingId,
  mappingVersion,
  checksumSha256,
}: {
  mappingId: string;
  mappingVersion: string;
  checksumSha256: string;
}) {
  return (
    mappingId === FISERV_PDF_MAPPING_IDENTITY.mappingId &&
    mappingVersion === FISERV_PDF_MAPPING_IDENTITY.mappingVersion &&
    checksumSha256 === FISERV_PDF_MAPPING_IDENTITY.checksumSha256
  );
}
