import { zipSync, strToU8 } from "fflate";
export function otherWorkbook(rows: string[][]) {
  const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return Buffer.from(
    zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook><sheets><sheet name="Sheet1" id="r1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        "<worksheet><sheetData>" +
          [
            [
              "MID",
              "DBA",
              "Activity_Month",
              "Processor",
              "Volume",
              "Transactions",
              "Residual",
            ],
            ...rows,
          ]
            .map(
              (r, i) =>
                `<row r="${i + 1}">` +
                r
                  .map(
                    (c, j) =>
                      `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${xml(c)}</t></is></c>`,
                  )
                  .join("") +
                "</row>",
            )
            .join("") +
          "</sheetData></worksheet>",
      ),
    }),
  );
}
