import { Transaction, TransactionType, Category, PaymentMethod, AIClarificationQuestion, AIMemoryMap } from '../../types/finance';
import { getLocalISODate } from '../../utils/dateUtils';
import { normalizeSpokenWordsAndNumbers } from '../voice/speechRecognition';

const DEFAULT_MEMORY: AIMemoryMap = {
  merchants: {
    'ccd': 'Food & Drinks',
    'starbucks': 'Food & Drinks',
    'swiggy': 'Food & Drinks',
    'zomato': 'Food & Drinks',
    'blinkit': 'Grocery',
    'zepto': 'Grocery',
    'instamart': 'Grocery',
    'uber': 'Travel',
    'ola': 'Travel',
    'amazon': 'Shopping',
    'flipkart': 'Shopping',
    'hpcl': 'Fuel',
    'bpcl': 'Fuel',
    'shell': 'Fuel'
  },
  contacts: {
    'rahul': 'Friend',
    'rohan': 'Friend',
    'priya': 'Sister',
    'mummy': 'Family',
    'papa': 'Family',
    'boss': 'Work'
  },
  paymentPreferences: {
    'petrol': 'UPI',
    'grocery': 'UPI',
    'milk': 'Cash'
  }
};

function formatDate(date: Date): string {
  return getLocalISODate(date);
}

/**
 * Strips digit-grouping commas inside Indian & Western formatted numbers
 * (e.g. "13,000" -> "13000", "1,50,000" -> "150000", "1,250,000.50" -> "1250000.50")
 * while preserving list-separator commas between distinct items (e.g. "Petrol 200, Chai 50").
 */
export function stripNumericGroupingCommas(input: string): string {
  if (!input) return '';
  const devanagariDigits = '०१२३४५६७८९';
  let s = input.replace(/[०-९]/g, ch => String(devanagariDigits.indexOf(ch)));
  // Match valid Indian (1,50,000) or Western (13,000 / 1,250,000) comma-grouped numbers, including after ₹ / Rs.
  s = s.replace(/\b\d{1,3}(?:(?:,\d{2})+,\d{3}|(?:,\d{3})+)(?:\.\d+)?\b/g, match => match.replace(/,/g, ''));
  // Also handle optional spaces right after comma ONLY when clearly part of currency e.g. "₹13,000" where ₹ precedes \d
  s = s.replace(/(₹|rs\.?\s*|inr\s*)\d{1,3}(?:(?:,\d{2})+,\d{3}|(?:,\d{3})+)(?:\.\d+)?/gi, match =>
    match.replace(/(\d),(\d)/g, '$1$2')
  );
  return s;
}

export function parseBankSMS(smsText: string): Transaction | null {
  const text = smsText.trim();
  // Only treat as Bank SMS when genuine bank SMS tokens exist (prevents hijacking normal chat like "Received Rs. 13,000 from Dr Prince")
  const hasBankSmsMarker =
    /\b(a\/c|acct|account|avl\.?\s*bal|available\s*bal|vpa|utr|ref\.?\s*no|imps|neft|rtgs|debited|credited\s+to|ending\s+with)\b|xx\d{2,4}/i.test(
      text
    );
  if (!hasBankSmsMarker) return null;

  const isDebit = /debited|spent|paid|withdrawn|deducted|sent/i.test(text);
  const isCredit = /credited|received|deposited|added/i.test(text);

  if (!isDebit && !isCredit) return null;

  const amountMatch =
    text.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i) ||
    text.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|rupees|inr)/i);
  if (!amountMatch) return null;

  const rawAmount = amountMatch[1].replace(/,/g, '');
  const amount = parseFloat(rawAmount);
  if (isNaN(amount) || amount <= 0) return null;

  const merchantMatch = text.match(/(?:to|from|at|vpa|info|for|by)\s+([A-Za-z0-9\s._@-]+?)(?:\.|\s+bal|\s+avl|\s+on|\s+ref|\s+utr|\s+a\/c|$)/i);
  const merchant = merchantMatch ? merchantMatch[1].trim() : undefined;

  let method: PaymentMethod = 'UPI';
  if (/upi|gpay|paytm|phonepe/i.test(text)) method = 'UPI';
  else if (/card|debit card|credit card/i.test(text)) method = 'Credit Card';
  else if (/atm|cash/i.test(text)) method = 'Cash';
  else if (/neft|rtgs|imps|net banking/i.test(text)) method = 'Bank Transfer';

  const type: TransactionType = isCredit ? 'income' : 'expense';
  const { category } = parseCategory(text);

  const title = merchant ? merchant : 'Bank Transaction (Reason Missing)';
  const isPending = !merchant;

  return {
    id: `tx_sms_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    amount,
    currency: '₹',
    type,
    category,
    title,
    merchant,
    paymentMethod: method,
    date: formatDate(new Date()),
    relativeDateText: 'Today',
    timestamp: Date.now(),
    confidenceScore: isPending ? 70 : 92,
    rawInput: text,
    shortDisplayTitle: title,
    notes: text,
    isPending
  };
}

function parseAmount(text: string): { amount: number | null; matchText: string | null } {
  const cleaned = normalizeSpokenWordsAndNumbers(stripNumericGroupingCommas(text)).replace(/(\d),(\d)/g, '$1$2');

  // 1. Multipliers: cr / crore, lakh / lac, k / thousand / hazaar, sau / hundred
  const multMatch = cleaned.match(
    /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|lakh|lac|lakhs|lacs|k|thousand|hazaar|hazar)\b/i
  );
  if (multMatch) {
    const base = parseFloat(multMatch[1]);
    const unit = multMatch[2].toLowerCase();
    const mult = unit.startsWith('cr') ? 10000000 : unit.startsWith('la') ? 100000 : 1000;
    const val = Math.round(base * mult * 100) / 100;
    if (!isNaN(val) && val > 0) {
      return { amount: val, matchText: multMatch[0] };
    }
  }

  // 2. Currency-tagged numbers first (e.g. "₹13000", "Rs. 13000", "13000 rs", "13000/-") so "2 months ₹13000" picks 13000!
  const currencyTagged =
    cleaned.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    cleaned.match(/(\d+(?:\.\d{1,2})?)\s*(?:rs\.?|rupees?|rupaye|inr|\/-)\b/i);
  if (currencyTagged && currencyTagged[1]) {
    const val = parseFloat(currencyTagged[1]);
    if (!isNaN(val) && val > 0) {
      return { amount: val, matchText: currencyTagged[0] };
    }
  }

  // 3. Plain numeric amount (if multiple numbers exist in one phrase like "Phase 2 Dr Prince 13000", pick the last/amount token > 0)
  const allNums = Array.from(cleaned.matchAll(/\b(\d+(?:\.\d{1,2})?)\b/g));
  if (allNums.length > 0) {
    // Prefer the largest or trailing financial figure when an earlier small integer is part of a label (e.g. "Phase 2 13000")
    const chosen = allNums.length > 1 && parseFloat(allNums[allNums.length - 1][1]) > 0
      ? allNums[allNums.length - 1]
      : allNums[0];
    const val = parseFloat(chosen[1]);
    if (!isNaN(val) && val > 0) {
      return { amount: val, matchText: chosen[0] };
    }
  }

  return { amount: null, matchText: null };
}

function parseDate(text: string): { date: string; relativeText: string; explicit: boolean } {
  const lower = text.toLowerCase();
  const today = new Date();

  if (lower.includes('kal') || lower.includes('yesterday')) {
    const yest = new Date(today);
    yest.setDate(today.getDate() - 1);
    return { date: formatDate(yest), relativeText: 'Yesterday', explicit: true };
  }

  if (lower.includes('parso') || lower.includes('day before yesterday')) {
    const dby = new Date(today);
    dby.setDate(today.getDate() - 2);
    return { date: formatDate(dby), relativeText: 'Day before yesterday', explicit: true };
  }

  if (lower.includes('aaj') || lower.includes('today')) {
    return { date: formatDate(today), relativeText: 'Today', explicit: true };
  }

  return { date: formatDate(today), relativeText: 'Today', explicit: false };
}

// AI decides category automatically; if confused, assign 'Others' (Miscellaneous)
function parseCategory(text: string, memory: AIMemoryMap = DEFAULT_MEMORY): { category: Category; confidenceBoost: number } {
  const lower = text.toLowerCase();

  const merchants = memory?.merchants || {};
  for (const [merchantKey, cat] of Object.entries(merchants)) {
    if (lower.includes(merchantKey)) {
      return { category: cat as Category, confidenceBoost: 20 };
    }
  }

  if (/petrol|diesel|fuel|cng|gasoline|engine oil|vehicle fuel/i.test(lower)) {
    return { category: 'Fuel', confidenceBoost: 25 };
  }
  if (/chai|tea|coffee|ccd|starbucks|food|lunch|dinner|breakfast|biryani|swiggy|zomato|restaurant|burger|pizza|samosa|momos|snack|khana|piya|churan|chooran|hajmola|candy|sweet|mithai|dosa|idli|paneer|chicken|mutton|roti|sabji|curry|thali|coke|pepsi|juice|lassi|soda|peena/i.test(lower)) {
    return { category: 'Food & Drinks', confidenceBoost: 25 };
  }
  if (/grocery|milk|doodh|sabzi|vegetables|fruit|kirana|ration|blinkit|zepto|instamart|bread|eggs|toothbrush|brush|toothpaste|paste|soap|shampoo|conditioner|detergent|harpic|tissue|wiper|cleaner|personal care|toiletries|atta|chawal|dal|rice|oil|masala|spices|namkeen|biscuit|kurkure|lays|chips/i.test(lower)) {
    return { category: 'Grocery', confidenceBoost: 25 };
  }
  if (/electricity|bijli|recharge|wifi|broadband|rent|kiraya|water bill|gas bill|mobile bill|maintenance/i.test(lower)) {
    return { category: 'Bills & Utilities', confidenceBoost: 25 };
  }
  if (/clothes|cloth|shirt|pants|amazon|flipkart|shopping|shoes|zara|myntra|dress/i.test(lower)) {
    return { category: 'Shopping', confidenceBoost: 25 };
  }
  if (/movie|cinema|netflix|hotstar|prime|game|gaming|concert|show|ticket/i.test(lower)) {
    return { category: 'Entertainment', confidenceBoost: 25 };
  }
  if (/cab|uber|ola|auto|metro|bus|flight|train|parking|toll|fastag|travel|rapido/i.test(lower)) {
    return { category: 'Travel', confidenceBoost: 25 };
  }
  if (/medicine|dawa|doctor|pharmacy|hospital|lab test|checkup|health/i.test(lower)) {
    return { category: 'Healthcare', confidenceBoost: 25 };
  }
  if (/sip|mutual fund|stock|stocks|crypto|share|investment|gold/i.test(lower)) {
    return { category: 'Investments', confidenceBoost: 25 };
  }
  if (/salary|stipend|wages|paycheck|tankhah/i.test(lower)) {
    return { category: 'Salary', confidenceBoost: 30 };
  }

  // If AI is confused, automatically assign Miscellaneous ('Others')
  return { category: 'Others', confidenceBoost: 0 };
}

const HINGLISH_SPELLING_MAP: Record<string, string> = {
  'doodh': 'Milk',
  'dudh': 'Milk',
  'chai': 'Tea',
  'sabzi': 'Vegetables',
  'sabji': 'Vegetables',
  'kirana': 'Grocery',
  'bijli': 'Electricity',
  'dawa': 'Medicine',
  'dawai': 'Medicine',
  'petrol': 'Petrol',
  'chooran': 'Churan',
  'kapde': 'Clothes'
};

export function autocorrectTitleSpelling(title: string): string {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    const mapped = HINGLISH_SPELLING_MAP[words[0].toLowerCase()];
    if (mapped) return mapped;
  }
  return words
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function normalizeInputText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function parsePaymentMethod(text: string): { method: PaymentMethod; explicit: boolean } {
  const lower = text.toLowerCase();
  if (/upi|gpay|paytm|phonepe|bhim|qr|scan/i.test(lower)) {
    return { method: 'UPI', explicit: true };
  }
  if (/cash|nagad|currency/i.test(lower)) {
    return { method: 'Cash', explicit: true };
  }
  if (/credit card|cc|axis card|hdfc card|icici card/i.test(lower)) {
    return { method: 'Credit Card', explicit: true };
  }
  if (/debit card|atm card/i.test(lower)) {
    return { method: 'Debit Card', explicit: true };
  }
  if (/bank transfer|neft|rtgs|imps|net banking/i.test(lower)) {
    return { method: 'Bank Transfer', explicit: true };
  }
  if (/wallet|paytm wallet/i.test(lower)) {
    return { method: 'Wallet', explicit: true };
  }

  return { method: 'UPI', explicit: false };
}

function parseTransactionTypeAndEntity(text: string): {
  type: TransactionType;
  person?: string;
  merchant?: string;
  extractedReason?: string;
  confidenceBoost: number;
} {
  const lower = text.toLowerCase();

  // 1. Check Borrowed first (e.g. "borrowed 500 from sarthak", "sarthak se 500 liye", "took 500 from praveen")
  if (/\b(borrowed|borrow|udhaar liya|udhaar liye|udhar liya|udhar liye|taken from|took from|took|liye|liya|se liye|se liya)\b/i.test(lower)) {
    const personMatch = text.match(/(?:from|se)\s+([A-Za-z]+)/i) || text.match(/([A-Za-z]+)\s+se\b/i);
    const rawName = personMatch ? personMatch[1] : extractName(text);
    const person = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase() : undefined;
    return { type: 'borrowed', person, extractedReason: person ? `Borrowed from ${person}` : 'Borrowed Money', confidenceBoost: 30 };
  }

  // 2. Check Lent / Direct Partner Transfer Given (e.g. "lent 500 to sarthak", "gave 500 to praveen", "sarthak ko 500 diye")
  if (/\b(lent out|lent to|lent|loaned|udhaar diya|udhaar diye|udhar diya|udhar diye|gave to|given to|ko diye|ko diya|bheje|bheja)\b/i.test(lower) ||
      (/\b(transfer|transferred|sent|gave|diye|diya|given)\b/i.test(lower) && /\b(mummy|mother|father|papa|family|brother|sister|sarthak|praveen|nandini|rahul|rohan)\b/i.test(lower))) {
    const personMatch = text.match(/(?:to|ko|for|lent|gave)\s+([A-Za-z]+)/i) || text.match(/([A-Za-z]+)\s+(?:ko|given)/i);
    const rawName = (personMatch && !/^(out|to|for|rs|rupees|cash|upi)$/i.test(personMatch[1])) ? personMatch[1] : extractName(text);
    const person = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase() : undefined;
    return { type: 'lent', person, extractedReason: person ? `Lent to ${person}` : undefined, confidenceBoost: 30 };
  }

  // 3. Check Income / Revenue / Client Retainers
  if (
    /\b(income|revenue|retainer|turnover|collection|payout|dividend|commission|bonus|freelance|earned|profit|sale|sales|returned|wapas|wapis|credited|received|aa gaye|aa gayi|aaye|aaya|mila|mile|mili|got back|got from|payment from|payment received|client payment|fee received|refund|salary|stipend|kamai|amdani)\b/i.test(
      lower
    )
  ) {
    const personMatch =
      text.match(/([A-Za-z]+)\s+(?:returned|wapas|gave)/i) ||
      text.match(/(?:from|se|by)\s+([A-Za-z]+)/i);
    const rawName =
      personMatch && !/^(rs|rupees|cash|upi|bank|client|revenue|income)$/i.test(personMatch[1])
        ? personMatch[1]
        : extractName(text);
    const person = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase() : undefined;
    return {
      type: 'income',
      person,
      extractedReason: person ? `Received from ${person}` : undefined,
      confidenceBoost: 30
    };
  }

  const reasonMatch = text.match(/(?:for|on|in|mein|par|pe)\s+([A-Za-z0-9\s._-]+?)(?:\s+today|\s+kal|\s+parso|\s+rs|\s+rupees|\s+\d+|$)/i);
  const extractedReason = reasonMatch ? reasonMatch[1].trim() : undefined;

  const merchantMatch = text.match(/(?:at|from|to)\s+([A-Za-z0-9\s]+)/i);
  const merchant = merchantMatch ? merchantMatch[1].trim() : undefined;
  return { type: 'expense', merchant, extractedReason, confidenceBoost: 20 };
}

function extractName(text: string): string | undefined {
  const names = ['Sarthak', 'Praveen', 'Nandini', 'Rahul', 'Rohan', 'Priya', 'Amit', 'Neha', 'Vikas', 'Mummy', 'Papa', 'Ankit', 'Suresh', 'Ramesh', 'Pooja', 'Karan'];
  for (const n of names) {
    if (new RegExp(`\\b${n}\\b`, 'i').test(text)) {
      return n;
    }
  }
  return undefined;
}

export function parseSingleInput(input: string, memory: AIMemoryMap = DEFAULT_MEMORY): Transaction {
  const smsResult = parseBankSMS(input);
  if (smsResult) return smsResult;

  const cleaned = normalizeInputText(normalizeSpokenWordsAndNumbers(stripNumericGroupingCommas(input.trim())));
  const { amount } = parseAmount(cleaned);
  const { date, relativeText } = parseDate(cleaned);
  const { category, confidenceBoost: catBoost } = parseCategory(cleaned, memory);
  const { method: paymentMethod, explicit: isPaymentExplicit } = parsePaymentMethod(cleaned);
  const { type, person, merchant, extractedReason, confidenceBoost: typeBoost } = parseTransactionTypeAndEntity(cleaned);

  let confidence = 50;
  if (amount !== null && amount > 0) confidence += 25;
  if (isPaymentExplicit) confidence += 10;
  confidence += catBoost + typeBoost;
  if (confidence > 99) confidence = 99;

  const fallbackAmount = amount || 0;
  let notes: string | undefined = undefined;
  let isPending = false;

  // Strip amounts, currencies, multipliers, action verbs, dates, and payment methods to isolate the pure item/entity title
  let strippedTitle = cleaned
    .replace(
      /(?:₹|rs\.?|inr)\s*\d+(?:,\d+)*(?:\.\d+)?\s*(?:cr|crore|crores|lakh|lac|lakhs|lacs|k|thousand|hazaar|hazar|sau|hundred|rs\.?|rupees?|rupaye|inr|\/-)?/gi,
      ' '
    )
    .replace(
      /\b\d+(?:,\d+)*(?:\.\d+)?\s*(?:cr|crore|crores|lakh|lac|lakhs|lacs|k|thousand|hazaar|hazar|sau|hundred|rs\.?|rupees?|rupaye|inr|\/-)?\b/gi,
      ' '
    )
    .replace(/^(?:hi|hello|hey|so|i|we)\s+(?:how are you|hope you are well)?\s*(?:so|then)?\s*/i, ' ')
    .replace(/\b(?:i|we|have|had|has|just|also)\b/gi, ' ')
    .replace(
      /\b(?:spent on|spent for|spent|spend|paid for|paid to|paid|bought|lent out|lent to|lent|loaned|borrowed from|borrowed|borrow|taken from|took from|took|received from|received|revenue from|income from|payment from|got from|got back|got|earned|credited|in the name of|in name of|named)\b/gi,
      ' '
    )
    .replace(
      /\b(?:via upi|by upi|by cash|in cash|upi|gpay|phonepe|paytm|cash|nagad|today|yesterday|day before yesterday|aaj|kal|parso|rupees|rupee|rupaye|rs|inr|lakh|lac|lakhs|crore|crores|hazaar|hazar|thousand)\b/gi,
      ' '
    )
    .replace(/^[:\-–—,\s]+|[:\-–—,\s]+$/g, '')
    .trim()
    .replace(/^(?:on|for|in|to|from|at|of|with|by|mein|par|pe|ko|se|ka|ki|ke)\b\s*/gi, '')
    .replace(/\s+\b(?:on|for|in|to|from|at|of|with|by|mein|par|pe|ko|se|ka|ki|ke|diye|diya|liye|liya|aaye|aaya|mila|mile|mili)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // If title mentions "revenue"/"income" alongside a client/project name (e.g. "Dr Prince revenue" or "Revenue: Client A"), strip redundant generic label
  if (strippedTitle && /\s/.test(strippedTitle)) {
    const withoutGenericIncomeWord = strippedTitle
      .replace(/^(?:revenue|income|retainer)[:\-–—\s]+|\s+(?:revenue|income)$/gi, '')
      .trim();
    if (withoutGenericIncomeWord.length >= 2) {
      strippedTitle = withoutGenericIncomeWord;
    }
  }

  let rawTitleCandidate = strippedTitle || extractedReason || merchant || person;
  let title = 'Reason Missing';

  if (rawTitleCandidate && rawTitleCandidate.length > 0) {
    const candidateWords = rawTitleCandidate.split(/\s+/).filter(Boolean);
    if (candidateWords.length > 4) {
      title = candidateWords.slice(0, 4).join(' ');
      notes = cleaned;
    } else if (candidateWords.length > 0) {
      title = candidateWords.join(' ');
    } else {
      isPending = true;
    }
  } else if (type === 'income') {
    title = person ? `Received from ${person}` : 'Income';
  } else if (type === 'lent') {
    title = person ? `Lent to ${person}` : 'Lent Money';
  } else if (type === 'borrowed') {
    title = person ? `Borrowed from ${person}` : 'Borrowed Money';
  } else {
    isPending = true;
  }

  // Filter out grammatical filler words, prepositions, or generic text from title
  const cleanTitleLower = title.toLowerCase().trim();
  const isFiller = /^(and|but|or|for|to|the|a|an|of|in|on|at|by|with|from|spent|spent rupees|rupees|rupee|rs|inr|cash|upi|today|yesterday|aaj|kal|parso|amount|reason missing|others|other)$/i.test(cleanTitleLower);

  if (isFiller || cleanTitleLower.length === 0) {
    if (type === 'income') title = 'Income';
    else if (type === 'lent') title = person ? `Lent to ${person}` : 'Lent Money';
    else if (type === 'borrowed') title = person ? `Borrowed from ${person}` : 'Borrowed Money';
    else {
      title = 'Reason Missing';
      isPending = true;
    }
  } else {
    title = autocorrectTitleSpelling(title);
  }

  return {
    id: `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    amount: fallbackAmount,
    currency: '₹',
    type,
    category,
    title,
    paymentMethod,
    merchant,
    person,
    date,
    relativeDateText: relativeText,
    timestamp: Date.now(),
    confidenceScore: isPending ? 70 : confidence,
    rawInput: input,
    shortDisplayTitle: title,
    notes,
    isPending
  };
}

function fragmentHasAmount(fragment: string): boolean {
  const { amount } = parseAmount(fragment);
  return amount !== null && amount > 0;
}

function isPureAmountFragment(fragment: string): boolean {
  if (!fragmentHasAmount(fragment)) return false;
  const withoutAmt = fragment
    .replace(
      /(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s*(?:cr|crore|crores|lakh|lac|lakhs|lacs|k|thousand|hazaar|hazar|sau|hundred|rs\.?|rupees?|rupaye|inr|\/-)?/gi,
      ' '
    )
    .replace(/[^A-Za-z]/g, '')
    .trim();
  return withoutAmt.length === 0;
}

export function parseMultiInput(text: string, memory: AIMemoryMap = DEFAULT_MEMORY): Transaction[] {
  if (!text || !text.trim()) return [];

  // 1. Strip digit-grouping commas FIRST ("13,000" -> "13000", "1,50,000" -> "150000") & convert spoken Hinglish number words
  const preNormalized = normalizeSpokenWordsAndNumbers(stripNumericGroupingCommas(text.trim()));
  const lowerText = preNormalized.toLowerCase().trim();
  let inheritType: TransactionType | null = null;

  if (/^(?:lent out|lent to|lent|loaned|gave to)\b/i.test(lowerText)) {
    inheritType = 'lent';
  } else if (/^(?:borrowed from|taken from|took from|borrowed)\b/i.test(lowerText)) {
    inheritType = 'borrowed';
  } else if (/^(?:received from|received|got from|income from|income|revenue from|revenue|retainer|credited)\b[:\-\s]/i.test(lowerText)) {
    inheritType = 'income';
  } else if (/^(?:spent on|paid for|bought|spent)\b/i.test(lowerText)) {
    inheritType = 'expense';
  }

  // 2. Split by newlines, semicolons, remaining list commas, 'and', 'aur', 'fir', 'then' (NEVER split on '.' which breaks decimals & "Rs." / "Dr.")
  const rawParts = preNormalized
    .split(/\n+|;|,|\b(?:and\s+then|after\s+that|and|aur|fir|phir|then)\b/i)
    .map(l => l.trim())
    .filter(Boolean);

  // 3. Re-join clause commas where a user wrote "Dr Prince, 13000" or "Revenue, 25000" or "13000, Dr Prince"
  let parts: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const curr = rawParts[i];
    const currHasAmt = fragmentHasAmount(curr);

    if (!currHasAmt && i + 1 < rawParts.length) {
      // Prefix label without amount ("Dr Prince" + "13000" -> "Dr Prince 13000")
      rawParts[i + 1] = `${curr} ${rawParts[i + 1]}`.trim();
      continue;
    }

    if (isPureAmountFragment(curr) && i + 1 < rawParts.length && !fragmentHasAmount(rawParts[i + 1])) {
      // Amount followed by trailing label ("13000" + "Dr Prince revenue" -> "13000 Dr Prince revenue")
      rawParts[i + 1] = `${curr} ${rawParts[i + 1]}`.trim();
      continue;
    }

    if (!currHasAmt && parts.length > 0 && isPureAmountFragment(parts[parts.length - 1])) {
      parts[parts.length - 1] = `${parts[parts.length - 1]} ${curr}`.trim();
      continue;
    }

    parts.push(curr);
  }

  // 4. If still a single combined line with multiple unseparated item-amount pairs (e.g. "30 banana 50 aloo 80 apple")
  if (parts.length === 1) {
    const singleLine = parts[0];
    const amountTokens = singleLine.match(/\b\d+(?:\.\d+)?\s*(?:cr|crore|lakh|lac|k|thousand|hazaar|rs\.?|rupees?|rupaye|inr)?\b/gi) || [];
    if (amountTokens.length > 1) {
      const multiMatches = singleLine.match(
        /(?:(?:(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s*(?:cr|crore|lakh|lac|k|thousand|hazaar|rs\.?|rupees?|rupaye|inr)?\s+(?:for\s+|on\s+)?[A-Za-z][A-Za-z.\s-]*)|(?:[A-Za-z][A-Za-z.\s-]*?\s+(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s*(?:cr|crore|lakh|lac|k|thousand|hazaar|rs\.?|rupees?|rupaye|inr)?))/gi
      );
      if (multiMatches && multiMatches.length > 1) {
        parts = multiMatches.map(p => p.trim()).filter(Boolean);
      }
    }
  }

  const results: Transaction[] = [];
  const hasExplicitOwnType = (segment: string) =>
    /\b(borrowed|borrow|udhaar liya|udhar liya|taken from|took from|lent out|lent to|lent|loaned|udhaar diya|udhar diya|gave to|given to|income|revenue|retainer|turnover|collection|payout|earned|profit|sale|sales|credited|received|aaye|aaya|mila|mile|refund|salary|stipend|spent|paid|bought)\b/i.test(
      segment
    );

  for (const part of parts) {
    if (!part) continue;
    const tx = parseSingleInput(part, memory);
    if (inheritType && !hasExplicitOwnType(part)) {
      tx.type = inheritType;
      if (tx.title === 'Reason Missing' && inheritType === 'income') {
        tx.title = 'Revenue';
        tx.shortDisplayTitle = 'Revenue';
        tx.isPending = false;
      }
    }
    if (tx.amount > 0) {
      results.push(tx);
    }
  }

  return results;
}

// Only build clarification for missing reason/name or amount — NEVER for category!
export function buildClarification(tx: Transaction): AIClarificationQuestion | null {
  if (tx.confidenceScore >= 85 && !tx.isPending) return null;

  if (!tx.amount || tx.amount === 0) {
    return {
      transactionId: tx.id,
      field: 'amount',
      prompt: `Please let me know the missing amount for "${tx.title}":`,
      options: [
        { label: '₹100', value: '100' },
        { label: '₹500', value: '500' },
        { label: '₹1000', value: '1000' },
        { label: '₹2000', value: '2000' }
      ],
      draftTransaction: tx
    };
  }

  if (tx.title === 'Reason Missing') {
    return {
      transactionId: tx.id,
      field: 'reason',
      prompt: `I recorded ₹${tx.amount}, but what was the reason/name for this entry?`,
      options: [
        { label: '⛽ Petrol Refill', value: 'Petrol Refill' },
        { label: '☕ Food / Dining', value: 'Food Dinner' },
        { label: '🛒 Groceries', value: 'Grocery Ration' },
        { label: '🤝 Sent to Friend', value: 'Rahul Loan' }
      ],
      draftTransaction: tx
    };
  }

  return null;
}

export function applySelfCorrection(lastTx: Transaction, correctionInput: string): Transaction {
  const updated = { ...lastTx };
  const lower = correctionInput.toLowerCase();

  const newPayment = parsePaymentMethod(correctionInput);
  if (newPayment.explicit) {
    updated.paymentMethod = newPayment.method;
  }

  const amountObj = parseAmount(correctionInput);
  if (amountObj.amount && amountObj.amount > 0) {
    updated.amount = amountObj.amount;
  }

  if (lower.includes('yesterday') || lower.includes('kal')) {
    const { date, relativeText } = parseDate(correctionInput);
    updated.date = date;
    updated.relativeDateText = relativeText;
  }

  const { category } = parseCategory(correctionInput);
  updated.category = category;

  updated.title = correctionInput.split(/\s+/).slice(0, 3).join(' ');
  updated.confidenceScore = 98;
  updated.isPending = false;
  return updated;
}
