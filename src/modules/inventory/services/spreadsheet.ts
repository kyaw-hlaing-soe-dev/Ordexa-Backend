import { parse } from 'csv-parse/sync';
import { Unzip, UnzipInflate } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { BadRequestException } from '@nestjs/common';
import { importLine, type ImportLine } from '../dto/session.dto.js';
import { combination } from '../dto/catalog.dto.js';

const decoder = new TextDecoder('utf-8', { fatal: true });
const invalid = () => {
  throw new BadRequestException('Invalid spreadsheet');
};
function workbook(bytes: Buffer) {
  const files = new Map<string, string>();
  let total = 0,
    entries = 0;
  const unzip = new Unzip((entry) => {
    if (
      ++entries > 100 ||
      /^xl\/worksheets\/sheet(?!1\.xml$).*xml$/.test(entry.name)
    )
      invalid();
    if (
      !['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].includes(entry.name)
    )
      return;
    if (files.has(entry.name)) invalid();
    const parts: Uint8Array[] = [];
    entry.ondata = (error, data, final) => {
      if (error || (total += data.length) > 1000000) invalid();
      parts.push(data);
      if (final) files.set(entry.name, decoder.decode(Buffer.concat(parts)));
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 512)
    unzip.push(bytes.subarray(i, i + 512), i + 512 >= bytes.length);
  function xml(name: string) {
    const text = files.get(name) ?? invalid();
    if (
      /<!DOCTYPE|<!ENTITY|<f[\s/>]/i.test(text) ||
      XMLValidator.validate(text) !== true
    )
      invalid();
    return new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: false,
      isArray: (tag) => ['si', 'row', 'c'].includes(tag),
    }).parse(text);
  }
  const shared: { t: string }[] = files.has('xl/sharedStrings.xml')
    ? xml('xl/sharedStrings.xml').sst.si
    : [];
  type Cell = { '@_r': string; '@_t'?: string; v?: string; is?: { t: string } };
  const rows: { c?: Cell[] }[] = xml('xl/worksheets/sheet1.xml').worksheet
    .sheetData.row;
  return rows.map((row) => {
    const result: string[] = [];
    for (const cell of row.c ?? []) {
      const ref = /^([A-Z])\d+$/.exec(cell['@_r']) ?? invalid();
      const index = ref[1].charCodeAt(0) - 65;
      const type = cell['@_t'];
      if (type && !['s', 'inlineStr', 'n', 'str'].includes(type)) invalid();
      const value =
        type === 's'
          ? shared[Number(cell.v)]?.t
          : type === 'inlineStr'
            ? cell.is?.t
            : (cell.v ?? '');
      if (typeof value !== 'string' || result[index] !== undefined) invalid();
      result[index] = value ?? invalid();
    }
    return Array.from(result, (v) => v ?? '');
  });
}
export function readSheet(format: 'csv' | 'xlsx', file: string) {
  try {
    const bytes = Buffer.from(file, 'base64');
    const rows: string[][] =
      format === 'xlsx'
        ? workbook(bytes)
        : parse(decoder.decode(bytes), {
            bom: true,
            skip_empty_lines: true,
            trim: true,
            max_record_size: 4096,
          });
    const header = rows.shift() ?? invalid();
    if (
      header.slice(0, 6).join(',') !==
        'group,name,sku,price,quantity,warehouse' ||
      !rows.length ||
      rows.length > 100 ||
      header.length > 18
    )
      invalid();
    const lines: ImportLine[] = [],
      errors: number[] = [];
    const seen = new Set<string>(),
      groups = new Map<string, string>(),
      skus = new Map<string, string>(),
      options = new Map<string, string>();
    rows.forEach((row, i) => {
      const [group, name, sku, price, qty, warehouse = ''] = row;
      const parsed = importLine.safeParse({
        line: i + 2,
        group,
        name,
        sku,
        price,
        quantity: /^\d+$/.test(qty) ? Number(qty) : -1,
        warehouse,
        options: header
          .slice(6)
          .flatMap((name, index) =>
            row[index + 6] ? [{ name, value: row[index + 6] }] : [],
          ),
      });
      if (
        !parsed.success ||
        row.length > header.length ||
        row.some((v) => /^\s*[=+@-]/.test(v))
      ) {
        errors.push(i + 2);
        return;
      }
      const line = parsed.data,
        key = line.sku.toLowerCase(),
        pair = JSON.stringify([key, line.warehouse.toUpperCase()]);
      const option = JSON.stringify([line.group, combination(line.options)]);
      const signature = JSON.stringify([option, line.price, line.sku]);
      if (
        seen.has(pair) ||
        (groups.has(line.group) && groups.get(line.group) !== line.name) ||
        (skus.has(key) && skus.get(key) !== signature) ||
        (options.has(option) && options.get(option) !== key)
      )
        errors.push(i + 2);
      seen.add(pair);
      groups.set(line.group, line.name);
      skus.set(key, signature);
      options.set(option, key);
      lines.push(line);
    });
    return { lines, errors };
  } catch {
    return invalid();
  }
}
