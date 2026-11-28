import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { BASE_FISERV_PDF_FIXTURE_VALUES } from "@/modules/applications/fiserv-pdf-fixtures/base-fixture.server";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/fill-fiserv-pdf";
import {
  FISERV_PDF_MAPPING_ENTRIES,
  FISERV_PDF_MAPPING_IDENTITY,
  FISERV_PDF_TEMPLATE_IDENTITY,
  validateFiservPdfCanonicalFieldLinks,
  validateFiservPdfInventoryContractTargets,
  type FiservPdfInventory,
  type FiservPdfMappingEntry,
} from "@/modules/applications/fiserv-pdf-mapping";

const python =
  process.env.FISERV_PDF_PYTHON ??
  path.join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3",
  );
const inventory = JSON.parse(
  readFileSync(
    path.join(
      process.cwd(),
      "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
    ),
    "utf8",
  ),
) as FiservPdfInventory;

const targetNames = [
  "App.Txn.Swiped",
  "App.Txn.Keyed",
  "App.Txn.Imprint",
  "App.Txn.Mail",
  "App.Txn.Phone",
  "App.Txn.Internet",
  "Pass.800",
  "Pass.804",
  "Pass.170",
  "Pass.164",
  "Flat.800",
  "Flat.804",
  "Flat.170",
  "Flat.164",
  "OtherFees.ChargebackRetrieval",
  "Info.ABA",
  "Info.DDA",
  "Info.Bank",
  "Banking.Name",
  "Site.Email",
  "Addendum.Info.3.0",
  "Addendum.Info.3.8",
  "Addendum.Info.3.30",
  "Addendum.Info.3.90",
];

const readbackScript = String.raw`
import base64, json, sys
from io import BytesIO
from pypdf import PdfReader
reader = PdfReader(BytesIO(base64.b64decode(sys.stdin.read())))
names = json.loads(sys.argv[1])
fields = reader.get_fields() or {}
widgets = {name: [] for name in names}
def value(name):
    field = fields.get(name)
    return None if field is None else str(field.get('/V', ''))
def full_field_name(annotation):
    parts = []
    node = annotation
    while node:
        if node.get('/T'):
            parts.append(str(node.get('/T')))
        parent = node.get('/Parent')
        node = parent.get_object() if parent else None
    return '.'.join(reversed(parts))
def effective_value(annotation):
    node = annotation
    while node:
        if node.get('/V') is not None:
            return node.get('/V')
        parent = node.get('/Parent')
        node = parent.get_object() if parent else None
    return ''
page_text = {str(index + 1): (page.extract_text() or '') for index, page in enumerate(reader.pages)}
page6_buttons = []
for page_number, page in enumerate(reader.pages):
    for annotation_ref in page.get('/Annots', []):
        annotation = annotation_ref.get_object()
        if annotation.get('/Subtype') != '/Widget':
            continue
        name = full_field_name(annotation)
        appearance = annotation.get('/AP')
        if appearance:
            appearance = appearance.get_object()
        if name in widgets:
            widgets[name].append({
                'page': page_number + 1,
                'value': str(effective_value(annotation) or ''),
                'hasNormalAppearance': bool(appearance and appearance.get('/N')),
            })
        if page_number != 5:
            continue
        node = annotation
        field_type = None
        while node:
            field_type = field_type or node.get('/FT')
            parent = node.get('/Parent')
            node = parent.get_object() if parent else None
        if str(field_type) == '/Btn':
            page6_buttons.append({
                'name': name,
                'value': str(effective_value(annotation) or ''),
                'appearance': str(annotation.get('/AS', '')),
            })
print(json.dumps({
    'fields': {name: value(name) for name in names},
    'widgets': widgets,
    'pageText': page_text,
    'page6Buttons': page6_buttons,
}))
`;

function readback(pdfBytes: Uint8Array) {
  const result = spawnSync(
    python,
    ["-c", readbackScript, JSON.stringify(targetNames)],
    { input: Buffer.from(pdfBytes).toString("base64"), encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    fields: Record<string, string | null>;
    widgets: Record<
      string,
      Array<{ page: number; value: string; hasNormalAppearance: boolean }>
    >;
    pageText: Record<string, string>;
    page6Buttons: Array<{ name: string; value: string; appearance: string }>;
  };
}

function assertWidgetAppearances(
  result: ReturnType<typeof readback>,
  names: readonly string[],
) {
  for (const name of names) {
    const canonicalValue = result.fields[name];
    assert.notEqual(canonicalValue, null, `${name} canonical field missing`);
    assert.ok(result.widgets[name]?.length > 0, `${name} widget missing`);
    assert.ok(
      result.widgets[name].every((widget) => widget.hasNormalAppearance),
      `${name} widget normal appearance missing`,
    );
    assert.ok(
      result.widgets[name].some((widget) => widget.value === canonicalValue),
      `${name} widget value did not match canonical field value`,
    );
  }
}

function assertPopulatedWidgetAppearances(result: ReturnType<typeof readback>) {
  assertWidgetAppearances(
    result,
    targetNames.filter((name) => result.fields[name] !== null && result.fields[name] !== ""),
  );
}

async function generate(
  scenarioId: string,
  overrides: Record<string, string | number | boolean | null>,
) {
  const output = await generateFiservPdfFromCanonicalValues({
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    scenarioId,
    generationMode: "recognizable_synthetic",
    valuesByCanonicalKey: { ...BASE_FISERV_PDF_FIXTURE_VALUES, ...overrides },
  });
  assert.equal(
    output.report.success,
    true,
    JSON.stringify(output.report.rows.filter((row) => row.result === "blocking_failure")),
  );
  assert.ok(output.pdfBytes);
  return output.pdfBytes;
}

async function main() {
  const transactionCases = [
    ["in-person", ["100", "0", "100", "0", "0", "0"]],
    ["phone", ["0", "100", "0", "0", "100", "0"]],
    ["online", ["0", "100", "0", "0", "0", "100"]],
    ["mixed", ["50", "50", "50", "0", "50", "0"]],
  ] as const;
  for (const [id, values] of transactionCases) {
    const [swiped, keyed, pos, mail, phone, internet] = values;
    const bytes = await generate(`10n-330-${id}`, {
      "processing.transactionMethod.swiped": swiped,
      "processing.transactionMethod.keyed": keyed,
      "processing.transactionMethod.pos": pos,
      "processing.transactionMethod.mail": mail,
      "processing.transactionMethod.phone": phone,
      "processing.transactionMethod.internet": internet,
    });
    const result = readback(bytes);
    assert.deepEqual(targetNames.slice(0, 6).map((name) => result.fields[name]), values, id);
    assertWidgetAppearances(result, targetNames.slice(0, 6));
  }

  const icPlus = readback(await generate("10n-330-ic-plus", {
    "pricing.flatRate.transactionFee": null,
    "pricing.flatRate.visaRate": null,
    "pricing.flatRate.mastercardRate": null,
    "pricing.flatRate.discoverRate": null,
    "pricing.flatRate.amexRate": null,
  }));
  assert.deepEqual(targetNames.slice(6, 10).map((name) => icPlus.fields[name]), ["1.95", "1.9", "2.05", "2.75"]);
  assert.deepEqual(targetNames.slice(10, 14).map((name) => icPlus.fields[name]), ["", "", "", ""]);
  assertWidgetAppearances(icPlus, targetNames.slice(6, 10));

  const flat = readback(await generate("10n-330-flat", {
    "pricing.icPlus.transactionFee": null,
    "pricing.icPlus.visaRate": null,
    "pricing.icPlus.mastercardRate": null,
    "pricing.icPlus.discoverRate": null,
    "pricing.icPlus.amexRate": null,
  }));
  assert.deepEqual(targetNames.slice(6, 10).map((name) => flat.fields[name]), ["", "", "", ""]);
  assert.deepEqual(targetNames.slice(10, 14).map((name) => flat.fields[name]), ["2.81", "2.8", "2.82", "2.83"]);
  assertWidgetAppearances(flat, targetNames.slice(10, 14));

  const surcharge = readback(await generate("10n-330-surcharge", {
    "pricing.mode": "surcharge",
    "pricing.icPlus.transactionFee": null,
    "pricing.icPlus.visaRate": null,
    "pricing.icPlus.mastercardRate": null,
    "pricing.icPlus.discoverRate": null,
    "pricing.icPlus.amexRate": null,
    "pricing.flatRate.transactionFee": null,
    "pricing.flatRate.visaRate": null,
    "pricing.flatRate.mastercardRate": null,
    "pricing.flatRate.discoverRate": null,
    "pricing.flatRate.amexRate": null,
  }));
  assert.deepEqual(targetNames.slice(6, 14).map((name) => surcharge.fields[name]), Array(8).fill(""));
  assert.ok(surcharge.page6Buttons.every((button) => ["", "/Off"].includes(button.value) && ["", "/Off"].includes(button.appearance)));

  const diagnosticBytes = await generate("10n-330-comprehensive-diagnostic", {});
  const diagnostic = readback(diagnosticBytes);
  assert.equal(diagnostic.fields["OtherFees.ChargebackRetrieval"], "35.00");
  assert.equal(diagnostic.fields["Info.ABA"], "021000021");
  assert.equal(diagnostic.fields["Info.DDA"], "000123456789");
  assert.equal(diagnostic.fields["Info.Bank"], "");
  assert.equal(diagnostic.fields["Banking.Name"], "");
  assert.equal(diagnostic.fields["Site.Email"], "");
  assert.deepEqual(
    ["Addendum.Info.3.0", "Addendum.Info.3.8", "Addendum.Info.3.30", "Addendum.Info.3.90"].map(
      (name) => diagnostic.fields[name],
    ),
    ["100", "0", "0", "0"],
  );
  assert.match(diagnostic.pageText["1"], /qa-business@example\.test/);
  assert.doesNotMatch(diagnostic.pageText["10"], /qa-business@example\.test/);
  assertPopulatedWidgetAppearances(diagnostic);

  const canonicalLinks = validateFiservPdfCanonicalFieldLinks();
  assert.deepEqual(canonicalLinks.findings, []);
  assert.equal(FISERV_PDF_MAPPING_IDENTITY.mappingVersion, "v3");
  assert.equal(FISERV_PDF_MAPPING_IDENTITY.entryCount, 112);
  assert.equal(fingerprint(FISERV_PDF_MAPPING_ENTRIES), FISERV_PDF_MAPPING_IDENTITY.checksumSha256);
  const validation = validateFiservPdfInventoryContractTargets(inventory);
  assert.deepEqual(validation.missingNamedTargets, []);
  assert.deepEqual(validation.incompatibleTargetTypes, []);
  assert.deepEqual(validation.duplicateDestinationOwners, []);

  const businessEmailOwner = FISERV_PDF_MAPPING_ENTRIES.find(
    (entry) => entry.canonicalKey === "business.email",
  ) as FiservPdfMappingEntry | undefined;
  assert.ok(businessEmailOwner);
  assert.ok(
    businessEmailOwner.targets?.some(
      (target) =>
        target.fieldName === "Business.Email.Page1Overlay" &&
        target.behavior === "graphical_or_coordinate_destination",
    ),
  );
  const section8SignatureOwner = FISERV_PDF_MAPPING_ENTRIES.find(
    (entry) => entry.canonicalKey === "signature.appearance",
  ) as FiservPdfMappingEntry | undefined;
  assert.deepEqual(section8SignatureOwner?.targets?.map((target) => target.fieldName), [
    "AgreementApproval.Section8.Signature",
  ]);

  const owner = FISERV_PDF_MAPPING_ENTRIES.find((entry) => entry.canonicalKey === "business.legalName");
  assert.ok(owner);
  const collision = validateFiservPdfInventoryContractTargets(inventory, [
    owner,
    { ...owner, canonicalKey: "test.duplicate" },
  ] as readonly FiservPdfMappingEntry[]);
  assert.equal(collision.duplicateDestinationOwners.length, 1);
  const overlayTarget = businessEmailOwner.targets?.find(
    (target) => target.fieldName === "Business.Email.Page1Overlay",
  );
  assert.ok(overlayTarget);
  const overlayCollision = validateFiservPdfInventoryContractTargets(inventory, [
    businessEmailOwner,
    {
      ...businessEmailOwner,
      canonicalKey: "test.duplicateOverlay",
      targets: [overlayTarget],
    },
  ] as readonly FiservPdfMappingEntry[]);
  assert.deepEqual(overlayCollision.duplicateDestinationOwners, [
    {
      fieldName: "Business.Email.Page1Overlay",
      canonicalKeys: ["business.email", "test.duplicateOverlay"],
    },
  ]);
  const numericButton = validateFiservPdfInventoryContractTargets(inventory, [{
    ...owner,
    canonicalKey: "pricing.testNumericButton",
    section: "pricing",
    targets: [{ fieldName: "TCK.Yes", fieldType: "text", behavior: "named_acroform_field" }],
  }] as readonly FiservPdfMappingEntry[]);
  assert.equal(numericButton.incompatibleTargetTypes.length, 1);

  const outputPath = process.env.FISERV_PDF_VISUAL_OUTPUT_PATH;
  if (outputPath) {
    mkdirSync(path.dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, diagnosticBytes);
  }
  console.log("Fiserv v3 PDF mapping, ownership, mode-isolation, and readback QA passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
