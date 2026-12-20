/**
 * Standard global date formatter for Hisaab Kitab.
 * Formats any date string, timestamp, or Date object as "DD MMM YY" (e.g., "03 Aug 26").
 */
export function formatGlobalDate(dateInput?: string | number | Date): string {
  if (!dateInput) {
    return formatDateToCustom(new Date());
  }

  try {
    let d: Date;
    if (typeof dateInput === 'number') {
      d = new Date(dateInput);
    } else if (typeof dateInput === 'string') {
      // If ISO format like '2026-08-03', split manually to prevent UTC shift
      const parts = dateInput.split('T')[0].split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        d = new Date(year, month, day);
      } else {
        d = new Date(dateInput);
      }
    } else {
      d = dateInput;
    }

    if (isNaN(d.getTime())) {
      return String(dateInput);
    }

    return formatDateToCustom(d);
  } catch {
    return String(dateInput);
  }
}

function formatDateToCustom(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthNames[d.getMonth()] || 'Aug';
  const year = String(d.getFullYear()).slice(-2); // "26"
  return `${day} ${month} ${year}`;
}

export function sortTransactionsLatestFirst<T extends { date?: string; timestamp?: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const getTime = (item: T) => {
      if (item.date) {
        const parts = item.date.split('T')[0].split('-');
        if (parts.length === 3) {
          return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)).getTime();
        }
      }
      return item.timestamp || 0;
    };
    const timeA = getTime(a);
    const timeB = getTime(b);
    if (timeA !== timeB) return timeB - timeA;
    return (b.timestamp || 0) - (a.timestamp || 0);
  });
}

export function getStartOfTodayTimestamp(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Returns local YYYY-MM-DD (prevents UTC shift between 12:00 AM and 5:30 AM IST).
 */
export function getLocalISODate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Safely parses numeric amounts from numbers or strings containing Indian/Western commas,
 * currency symbols, Devanagari digits, or multipliers (k, lakh, lac, cr, crore, hazaar, thousand).
 */
export function parseSafeAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;

  const devanagariDigits = '०१२३४५६७८९';
  let str = String(raw)
    .replace(/[०-९]/g, ch => String(devanagariDigits.indexOf(ch)))
    .replace(/(\d),(?=\d)/g, '$1')
    .trim();

  if (!str) return 0;

  const multMatch = str.match(/(-?\d+(?:\.\d+)?)\s*(cr|crore|crores|lakh|lac|lakhs|lacs|k|thousand|hazaar|hazar)\b/i);
  if (multMatch) {
    const base = parseFloat(multMatch[1]);
    const unit = multMatch[2].toLowerCase();
    if (!Number.isFinite(base)) return 0;
    if (unit.startsWith('cr')) return Math.round(base * 10000000 * 100) / 100;
    if (unit.startsWith('la')) return Math.round(base * 100000 * 100) / 100;
    return Math.round(base * 1000 * 100) / 100;
  }

  const cleaned = str.replace(/[^0-9.-]/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? val : 0;
}
