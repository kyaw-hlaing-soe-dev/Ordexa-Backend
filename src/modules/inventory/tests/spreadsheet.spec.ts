import { it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readSheet } from '../services/spreadsheet.js';
const header = 'group,name,sku,price,quantity,warehouse,Size';
const row = 'A,အင်္ကျီ,001,12000,5,MAIN,M';
const csv = (line: string) =>
  readSheet('csv', Buffer.from(header + '\n' + line).toString('base64'));
it('keeps Myanmar and leading zeros and identifies bad lines', () => {
  expect(csv(row).lines[0]).toMatchObject({
    name: 'အင်္ကျီ',
    sku: '001',
    quantity: 5,
  });
  expect(csv(row + '\n' + row).errors).toEqual([3]);
  expect(csv(row.replace('12000', '=1+2')).errors).toEqual([2]);
});
it('reads bounded Excel sheets and rejects formulas', () => {
  const rows = [header, row]
    .map(
      (r, i) =>
        '<row>' +
        r
          .split(',')
          .map(
            (v, j) =>
              '<c r="' +
              String.fromCharCode(65 + j) +
              (i + 1) +
              '" t="inlineStr"><is><t>' +
              v +
              '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('');
  const read = (data: string) =>
    readSheet(
      'xlsx',
      Buffer.from(
        zipSync({
          'xl/worksheets/sheet1.xml': strToU8(
            '<worksheet><sheetData>' + data + '</sheetData></worksheet>',
          ),
        }),
      ).toString('base64'),
    );
  expect(read(rows)).toEqual(csv(row));
  expect(() => read(rows.replace('001', '<f>1</f>'))).toThrow();
});
