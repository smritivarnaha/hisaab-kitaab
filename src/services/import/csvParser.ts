import { Transaction } from '../../types/finance';
import { parseSingleInput } from '../ai/parser';
import { getLocalISODate, parseSafeAmount } from '../../utils/dateUtils';

export interface ImportSummary {
  totalParsed: number;
  totalAmount: number;
  transactions: Transaction[];
  failedRows: number;
}

/**
 * RFC-4180 quote-aware CSV row splitter so quoted amounts like "13,000.00"
 * and narrations like "UPI/DR PRINCE, SEO" are never split mid-column.
 */
export function splitCsvRow(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols.map(c => c.replace(/^["']|["']$/g, '').trim());
}

export function parseCSVStatement(csvText: string): ImportSummary {
  const lines = csvText.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) {
    return { totalParsed: 0, totalAmount: 0, transactions: [], failedRows: 0 };
  }

  const headerCols = splitCsvRow(lines[0]).map(c => c.toLowerCase());

  let dateIdx = headerCols.findIndex(c => /\b(date|txn\s*date|value\s*date|time)\b/i.test(c));
  let descIdx = headerCols.findIndex(c =>
    /\b(description|desc|narration|particulars?|details|remarks?|title|merchant)\b/i.test(c)
  );
  let amountIdx = headerCols.findIndex(c =>
    /\b(amount|debit|dr|withdrawal|withdraw|spent|value)\b/i.test(c)
  );
  let creditIdx = headerCols.findIndex(
    (c, idx) => idx !== descIdx && /\b(credit|cr|deposit|received|income)\b/i.test(c)
  );
  let typeIdx = headerCols.findIndex(c => /\b(type|dr\/cr|cr\/dr)\b/i.test(c));

  if (dateIdx === -1) dateIdx = 0;
  if (descIdx === -1) descIdx = 1;
  if (amountIdx === -1) amountIdx = 2;

  const transactions: Transaction[] = [];
  let totalAmount = 0;
  let failed = 0;

  for (let i = 1; i < lines.length; i++) {
    const columns = splitCsvRow(lines[i]);
    if (columns.length < 2) {
      failed++;
      continue;
    }

    const rawDate = columns[dateIdx] || getLocalISODate();
    const description = columns[descIdx] || 'Bank Statement Import';

    let isIncome = false;
    let amount = parseSafeAmount(columns[amountIdx]);

    if (creditIdx !== -1 && columns[creditIdx]) {
      const creditVal = parseSafeAmount(columns[creditIdx]);
      if (creditVal > 0) {
        amount = creditVal;
        isIncome = true;
      }
    }

    if (typeIdx !== -1 && columns[typeIdx]) {
      if (/\b(cr|credit|income|deposit)\b/i.test(columns[typeIdx])) {
        isIncome = true;
      }
    }

    if (amount < 0) {
      amount = Math.abs(amount);
    }

    if (!amount || amount <= 0) {
      failed++;
      continue;
    }

    const parsed = parseSingleInput(`${description} ${amount}`, {
      merchants: {},
      contacts: {},
      paymentPreferences: {}
    });
    parsed.amount = amount;
    parsed.type = isIncome ? 'income' : 'expense';
    parsed.date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : getLocalISODate();
    parsed.notes = `Imported: ${description}`;
    parsed.isPending = false;

    transactions.push(parsed);
    totalAmount += amount;
  }

  return {
    totalParsed: transactions.length,
    totalAmount,
    transactions,
    failedRows: failed
  };
}
