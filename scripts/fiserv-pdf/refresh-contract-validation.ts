import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  FISERV_PDF_MAPPING_ENTRIES,
  validateFiservPdfInventoryContractTargets,
  type FiservPdfInventory,
} from "@/modules/applications/fiserv-pdf-mapping";

const inventoryPath = path.join(
  process.cwd(),
  "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
);
const inventory = JSON.parse(
  readFileSync(inventoryPath, "utf8"),
) as FiservPdfInventory;
const refreshed: FiservPdfInventory = {
  ...inventory,
  contractValidation: validateFiservPdfInventoryContractTargets(
    inventory,
    FISERV_PDF_MAPPING_ENTRIES,
  ),
};

writeFileSync(inventoryPath, `${JSON.stringify(refreshed, null, 2)}\n`);
console.log(
  `Refreshed ${refreshed.contractValidation.contractEntryCount} Fiserv v3 mapping entries.`,
);
