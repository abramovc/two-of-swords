import "server-only";

import {
  buildOperationalEmailContent,
  type OperationalEmailViewModel,
} from "@/lib/email/operational";

function formatRow(label: string, value: string) {
  return `${label.padEnd(10)} ${value}`;
}

export function renderOperationalEmailText(viewModel: OperationalEmailViewModel) {
  const content = buildOperationalEmailContent(viewModel);
  const title =
    viewModel.type === "document_request_completed"
      ? "PAYLINE - DOCUMENT REQUEST"
      : "PAYLINE - NEW APPLICATION";
  const rows = content.rows.map((row) => formatRow(`${row.label}:`, row.value));

  return [
    title,
    "",
    `${content.headline}.`,
    "",
    ...rows,
    "",
    `${content.cta}:`,
    content.reviewUrl,
    "",
    ...content.footerLines,
  ]
    .filter((line, index, lines) => {
      return !(line === "" && lines[index - 1] === "");
    })
    .join("\n");
}
