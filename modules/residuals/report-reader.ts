import "server-only";
import { unzipSync } from "fflate";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import * as XLSX from "xlsx";
import { ORIGINAL_MAX_BYTES, type FileFormat } from "./intake-contracts";

export type Cell = {
  text: string;
  kind: "text" | "xml-number" | "binary-number";
  binary?: string;
};
export type Sheet = Map<number, Map<number, Cell>>;
export type ReportBook = Map<string, Sheet>;
const MAX_ROWS = 20_000,
  MAX_COLUMNS = 512,
  MAX_CELLS = 300_000;
const blank: Cell = { text: "", kind: "text" };
export const cell = (sheet: Sheet, row: number, column: number): Cell =>
  sheet.get(row)?.get(column) ?? blank;
export class ReportError extends Error {}
export function unsupported(): never {
  throw new ReportError(
    "Unsupported or changed report structure. No revenue added.",
  );
}
function add(sheet: Sheet, row: number, column: number, value: Cell) {
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(column) ||
    row < 1 ||
    row > MAX_ROWS ||
    column < 0 ||
    column >= MAX_COLUMNS ||
    value.text.length > 16_000
  )
    unsupported();
  if (!sheet.has(row)) sheet.set(row, new Map());
  if (sheet.get(row)!.has(column)) unsupported();
  sheet.get(row)!.set(column, value);
}

// RFC4180 fields stay strings, including leading zeros and scientific-looking IDs.
function csv(bytes: Buffer): ReportBook {
  const text = new TextDecoder("utf-8", { fatal: true })
    .decode(bytes)
    .replace(/^\uFEFF/, "");
  if (text.includes("\0")) unsupported();
  const sheet: Sheet = new Map();
  let row = 1,
    column = 0,
    field = "",
    quoted = false,
    closed = false,
    count = 0;
  const emit = () => {
    if (++count > MAX_CELLS) unsupported();
    add(sheet, row, column++, { text: field, kind: "text" });
    field = "";
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += ch;
    } else if (ch === '"') {
      if (field || closed) unsupported();
      quoted = true;
    } else if (ch === ",") emit();
    else if (ch === "\r" || ch === "\n") {
      emit();
      row++;
      column = 0;
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else {
      if (closed) unsupported();
      field += ch;
    }
  }
  if (quoted) unsupported();
  if (field || closed || column) emit();
  return new Map([["CSV", sheet]]);
}

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  isArray: (name: string) =>
    ["sheet", "Relationship", "si", "row", "c", "r"].includes(name),
});
type TextNode =
  string | { t?: TextNode; "#text"?: string; r?: { t: TextNode }[] };
function textOf(v: TextNode | undefined): string {
  if (typeof v === "string") return v;
  if (!v) return "";
  return (
    v["#text"] ??
    (v.t ? textOf(v.t) : (v.r ?? []).map((x) => textOf(x.t)).join(""))
  );
}
type XmlCell = {
  "@_r": string;
  "@_t"?: string;
  v?: TextNode;
  is?: TextNode;
  f?: unknown;
};
function xlsx(bytes: Buffer): ReportBook {
  let expanded = 0,
    entries = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (
        ++entries > 256 ||
        (expanded += f.originalSize) > 40_000_000 ||
        f.name.includes("..") ||
        /vbaProject|externalLinks/i.test(f.name)
      )
        unsupported();
      return true;
    },
  });
  const xml = (path: string) => {
    const body = files[path];
    if (!body || body.length > 16_000_000) unsupported();
    const s = new TextDecoder("utf-8", { fatal: true }).decode(body);
    if (/<!DOCTYPE|<!ENTITY/i.test(s) || XMLValidator.validate(s) !== true)
      unsupported();
    return parser.parse(s);
  };
  const wb = xml("xl/workbook.xml") as {
    workbook: { sheets: { sheet: { "@_name": string; "@_id": string }[] } };
  };
  const rels = xml("xl/_rels/workbook.xml.rels") as {
    Relationships: {
      Relationship: {
        "@_Id": string;
        "@_Target": string;
        "@_TargetMode"?: string;
      }[];
    };
  };
  const strings = files["xl/sharedStrings.xml"]
    ? ((xml("xl/sharedStrings.xml") as { sst: { si: TextNode[] } }).sst.si?.map(
        textOf,
      ) ?? [])
    : [];
  const book: ReportBook = new Map();
  let count = 0;
  for (const s of wb.workbook.sheets.sheet) {
    if (book.size >= 16 || book.has(s["@_name"])) unsupported();
    const rel = rels.Relationships.Relationship.find(
      (r) => r["@_Id"] === s["@_id"],
    );
    if (!rel || rel["@_TargetMode"] === "External") unsupported();
    const target = rel["@_Target"].replace(/^\//, "");
    if (target.includes("..")) unsupported();
    const data = xml(target.startsWith("xl/") ? target : `xl/${target}`) as {
      worksheet: { sheetData: { row?: { "@_r": string; c?: XmlCell[] }[] } };
    };
    const sheet: Sheet = new Map();
    let previousRow = 0;
    for (const row of data.worksheet.sheetData.row ?? []) {
      const rowNumber =
        row["@_r"] === undefined ? previousRow + 1 : Number(row["@_r"]);
      if (rowNumber <= previousRow) unsupported();
      previousRow = rowNumber;
      let previousColumn = -1;
      for (const c of row.c ?? []) {
        if (
          ++count > MAX_CELLS ||
          c.f !== undefined ||
          (c["@_r"] !== undefined && !/^[A-Z]+[1-9]\d*$/.test(c["@_r"]))
        )
          unsupported();
        const pos =
          c["@_r"] === undefined
            ? { r: rowNumber - 1, c: previousColumn + 1 }
            : XLSX.utils.decode_cell(c["@_r"]);
        if (pos.r + 1 !== rowNumber || pos.c <= previousColumn) unsupported();
        previousColumn = pos.c;
        // XML attributes (notably xml:space="preserve") wrap <v> text in an
        // object. Unwrap its lexical text without trimming or numeric coercion.
        const raw = textOf(c.v);
        let value: Cell;
        if (c["@_t"] === "s") {
          if (!/^\d+$/.test(raw) || strings[Number(raw)] === undefined)
            unsupported();
          value = { text: strings[Number(raw)], kind: "text" };
        } else if (c["@_t"] === "inlineStr")
          value = { text: textOf(c.is), kind: "text" };
        else if (!c["@_t"] || c["@_t"] === "n")
          value = { text: raw, kind: "xml-number" };
        else if (c["@_t"] === "str") value = { text: raw, kind: "text" };
        else unsupported();
        add(sheet, pos.r + 1, pos.c, value);
      }
    }
    book.set(s["@_name"], sheet);
  }
  return book;
}

function xls(bytes: Buffer): ReportBook {
  if (bytes.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1")
    unsupported();
  const wb = XLSX.read(bytes, {
    type: "buffer",
    cellFormula: true,
    cellText: false,
    cellDates: false,
    bookVBA: true,
  });
  if (wb.vbaraw || wb.SheetNames.length > 16) unsupported();
  const book: ReportBook = new Map();
  let count = 0;
  for (const name of wb.SheetNames) {
    const sheet: Sheet = new Map();
    for (const [address, c] of Object.entries(wb.Sheets[name])) {
      if (address.startsWith("!")) continue;
      if (++count > MAX_CELLS || c.f || !["n", "s", "z"].includes(c.t))
        unsupported();
      const pos = XLSX.utils.decode_cell(address);
      if (c.t === "n") {
        if (typeof c.v !== "number" || !Number.isFinite(c.v)) unsupported();
        const binary = Buffer.alloc(8);
        binary.writeDoubleLE(c.v);
        add(sheet, pos.r + 1, pos.c, {
          text: String(c.v),
          kind: "binary-number",
          binary: binary.toString("hex"),
        });
      } else
        add(sheet, pos.r + 1, pos.c, {
          text: c.t === "z" ? "" : String(c.v ?? ""),
          kind: "text",
        });
    }
    book.set(name, sheet);
  }
  return book;
}

export function readReport(bytes: Buffer, format: FileFormat): ReportBook {
  if (!bytes.length || bytes.length > ORIGINAL_MAX_BYTES) unsupported();
  try {
    return format === "csv"
      ? csv(bytes)
      : format === "xlsx"
        ? xlsx(bytes)
        : xls(bytes);
  } catch (e) {
    if (e instanceof ReportError) throw e;
    return unsupported();
  }
}
