import { Category, CATEGORIES_LIST, ReceiptData } from '../../types/finance';
import { isValidGeminiKey } from '../../utils/aiKeys';
import { apiUrl } from '../../utils/apiUrl';
import { getLocalISODate, parseSafeAmount } from '../../utils/dateUtils';

function fileToBase64Payload(file: File): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        const [header, base64] = reader.result.split(',');
        const mimeMatch = header?.match(/data:([^;]+);base64/);
        resolve({
          mimeType: mimeMatch?.[1] || file.type || 'image/jpeg',
          data: base64 || ''
        });
      } else {
        reject(new Error('Failed to read image file'));
      }
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function processReceiptImage(
  file: File,
  geminiApiKey?: string,
  userId?: string
): Promise<ReceiptData> {
  const { mimeType, data: base64Data } = await fileToBase64Payload(file);
  if (!base64Data) {
    throw new Error('Could not read receipt image');
  }

  const prompt = `You are an expert Indian receipt, invoice, and UPI payment screenshot parser.
Extract the financial details from this image and return ONLY a valid JSON object matching this exact schema:
{
  "merchant": "Clean vendor, client, or party name",
  "date": "YYYY-MM-DD",
  "totalAmount": 1450,
  "type": "expense",
  "confidence": 96,
  "items": [
    { "name": "Item or payment description", "price": 1450, "category": "Grocery" }
  ]
}
Rules:
- Set "type" to "income" if the screenshot shows money RECEIVED / CREDITED to the user; otherwise "expense".
- "totalAmount" must be a pure number (remove commas like 13,000 -> 13000).
- "category" must be one of: ${CATEGORIES_LIST.join(', ')}.
- If no date is visible on the receipt, use "${getLocalISODate()}".`;

  const contents = [
    {
      role: 'user',
      parts: [
        { inlineData: { mimeType, data: base64Data } },
        { text: prompt }
      ]
    }
  ];

  let rawResponseData: any = null;
  const activeKey = isValidGeminiKey(geminiApiKey) ? geminiApiKey!.trim() : '';

  if (activeKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${activeKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              thinkingConfig: { thinkingLevel: 'LOW' }
            }
          })
        }
      );
      if (res.ok) {
        rawResponseData = await res.json();
      }
    } catch {}
  }

  if (!rawResponseData) {
    const proxyRes = await fetch(apiUrl('/api/gemini-agent'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: userId || 'praveen',
        apiKey: activeKey || undefined,
        contents,
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'LOW' }
        }
      })
    });
    if (proxyRes.ok) {
      const proxyJson = await proxyRes.json();
      if (proxyJson?.ok && proxyJson?.data) {
        rawResponseData = proxyJson.data;
      }
    }
  }

  const parts = rawResponseData?.candidates?.[0]?.content?.parts || [];
  const textPart = parts.find((p: any) => typeof p?.text === 'string' && !p?.thought) || parts[0];
  const rawText = textPart?.text;

  if (!rawText) {
    throw new Error('Could not detect receipt details. Please take a clearer photo.');
  }

  const cleanedJson = String(rawText)
    .replace(/^```json/i, '')
    .replace(/^```/i, '')
    .replace(/```$/i, '')
    .trim();
  const parsed = JSON.parse(cleanedJson);
  const amount = parseSafeAmount(parsed.totalAmount);

  if (amount <= 0) {
    throw new Error('No valid rupee amount detected on this receipt. You can enter or edit it manually.');
  }

  const safeDate =
    typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
      ? parsed.date
      : getLocalISODate();

  const items =
    Array.isArray(parsed.items) && parsed.items.length > 0
      ? parsed.items.map((it: any) => ({
          name: String(it.name || parsed.merchant || 'Receipt Item'),
          price: parseSafeAmount(it.price) || amount,
          category: CATEGORIES_LIST.includes(it.category as Category)
            ? (it.category as Category)
            : ('Others' as Category)
        }))
      : [
          {
            name: String(parsed.merchant || 'Receipt Item'),
            price: amount,
            category: 'Others' as Category
          }
        ];

  return {
    merchant: String(parsed.merchant || 'Scanned Receipt').trim(),
    date: safeDate,
    totalAmount: amount,
    type: parsed.type === 'income' ? 'income' : 'expense',
    confidence: Number(parsed.confidence || 95),
    items
  };
}
