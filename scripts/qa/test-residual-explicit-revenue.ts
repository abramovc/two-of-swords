import assert from 'node:assert/strict';
import { normalizeReport, EXPLICIT_ADAPTER, ADAPTER_VERSION } from '@/modules/residuals/report-adapters';
import headers from '@/modules/residuals/report-headers.json';
import { decimal, add, zero, decimalText } from '@/modules/residuals/decimal';
import * as XLSX from 'xlsx';
const csv = (rows:string[][]) => Buffer.from(rows.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n'));
const xlsx = (name:string,rows:string[][]) => {
  const b=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet(rows),name);
  return XLSX.write(b,{type:'buffer',bookType:'xlsx'}) as Buffer;
};
const h = headers['maverick:CSV'].find(v=>v.length===56 && v.includes('MID'))!;
assert(h,'Native 56-column variant must exist');
const amounts=['123.4567890123456789','-9.25','0',''];
const rows=[h, ...amounts.map((value,i)=>h.map(k=>({
  'Date':'Oct-26','MID':`000${i}`,'ACH ID':`000${i}`,'DBA':'Synthetic merchant',
  'Agent Payout':value,'Agent Net Revenue':'777.77','Total Net Revenue':'999.99',
  'Agent Split':'0.01',
}[k] ?? '0')))];
const explicit=rows.map(r=>[...r]); explicit[0][h.indexOf('Agent Payout')]='Payline Residual';
const r=normalizeReport('maverick','csv',csv(explicit),'2026-10-01');
assert.equal(r.adapterVersion,EXPLICIT_ADAPTER);
assert.deepEqual(r.lines.map(l=>l.amount),['123.4567890123456789','-9.25','0',null]);
assert.equal(decimalText(r.lines.reduce((s,l)=>add(s,decimal(l.amount??'0')),zero())),'114.2067890123456789');
assert.equal(r.lines[0].identifiers[0].value,'0000');
const native=normalizeReport('maverick','csv',csv(rows),'2026-10-01');
assert.equal(native.adapterVersion,ADAPTER_VERSION);assert.equal(native.lines[0].amount,'777.77');
// Move AR to the first position, retain competing amounts and add unrelated data.
const index=h.indexOf('Agent Payout');
const moved=explicit.map(row=>[row[index],...row.filter((_,i)=>i!==index),'unrelated']);
moved[0][0]='Payline Residuals';moved[0][moved[0].length-1]='Extra native detail';
assert.deepEqual(normalizeReport('maverick','csv',csv(moved),'2026-10-01').lines.map(l=>l.amount),r.lines.map(l=>l.amount));
const appended=rows.map((row,i)=>[...row,i===0?'Payline Residual':amounts[i-1]]);
assert.deepEqual(normalizeReport('maverick','csv',csv(appended),'2026-10-01').lines.map(l=>l.amount),r.lines.map(l=>l.amount));
for (const bad of [
  explicit.map((row,i)=>[...row,i===0?'Payline Residuals':'1']),
  explicit.map((row,i)=>[...row,i===0?'Payline Residual':'1']),
  explicit.map(row=>row.filter((_,i)=>i!==h.indexOf('Date'))),
  explicit.map(row=>row.filter((_,i)=>i!==h.indexOf('MID'))),
]) assert.throws(()=>normalizeReport('maverick','csv',csv(bad),'2026-10-01'));
assert.throws(()=>normalizeReport('maverick','csv',csv(explicit),'2026-11-01'),/Unexpected source period/);
const invalid=explicit.map(r=>[...r]);invalid[1][index]='=1+2';
assert.throws(()=>normalizeReport('maverick','csv',csv(invalid),'2026-10-01'),/Invalid Payline Residual at row 2/);
// Cross-source: choose Setup Fee instead of the historical Residual Amount.
const ah=headers['authnet:CSV'][0], ar=[ah,ah.map(k=>({'Payment Gateway ID':'00008','Reference ID':'009','Setup Fee':'12.3456','Residual Amount':'100','Collection Month':'9','Collection Year':'2026'}[k]??'0'))];
ar[0]=ar[0].map(k=>k==='Setup Fee'?'Payline Residual':k);
assert.equal(normalizeReport('authnet','csv',csv(ar),'2026-10-01').lines[0].amount,'12.3456');
// Nuvei keeps native Total exclusion even when an earlier column is authoritative.
const nh=headers['nuvei:PPI'][0], nr=[nh,nh.map(k=>({'MID':'0009','DBA Name':'Synthetic','Agent Net':'99','Agent Share':'0.5','Total Profit':'7.125'}[k]??'0')),nh.map(k=>k==='MID'?'Total':'')];
const gross=nh.indexOf('Total Profit');assert(gross>=0);nr[0]=nr[0].map(k=>k==='Total Profit'?'Payline Residual':k);
const nuvei=normalizeReport('nuvei','xlsx',xlsx('PPI',nr),'2026-10-01');
assert.equal(nuvei.lines.length,1);assert.equal(nuvei.lines[0].amount,'7.125');
assert.throws(()=>normalizeReport('nuvei','xlsx',xlsx('PPI',nr.slice(0,2)),'2026-10-01'));
console.log('PASS explicit native competing columns, moved/appended aliases, exact amounts, zero/unknown, identity/period guards, legacy mapping, Authnet and Nuvei detail/Total');
