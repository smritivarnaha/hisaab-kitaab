import React, { useState } from 'react';
import { ChatMessage, Transaction } from '../../types/finance';
import { Bot, User, CheckCircle2, Check, Trash2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatGlobalDate, parseSafeAmount } from '../../utils/dateUtils';

interface Props {
  message: ChatMessage;
}

function renderInlineSpans(line: string, isUserBubble = false): React.ReactNode[] {
  const tokens = line.split(/(\*\*.*?\*\*|`[^`]+`|\*[^*\s][^*]*?\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className={`font-extrabold ${isUserBubble ? 'text-[#93E044]' : 'text-[#0D2E14]'}`}>
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
            isUserBubble ? 'bg-white/15 text-white' : 'bg-[#F3F5F1] text-[#0D2E14] border border-[#E2E8E0]'
          }`}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={i} className={`italic ${isUserBubble ? 'text-emerald-100' : 'text-slate-700'}`}>
          {tok.slice(1, -1)}
        </em>
      );
    }
    return tok;
  });
}

function renderRichMarkdown(text: string, isUserBubble = false): React.ReactNode {
  if (!text) return null;
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Markdown Table detection (| Col1 | Col2 |)
    if (
      trimmed.startsWith('|') &&
      trimmed.endsWith('|') &&
      i + 1 < lines.length &&
      /^\|\s*[:\-]+/.test(lines[i + 1].trim())
    ) {
      const parseCells = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map(c => c.trim());

      const headers = parseCells(trimmed);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseCells(lines[i]));
        i++;
      }

      blocks.push(
        <div key={`tbl_${i}`} className="my-2 overflow-x-auto rounded-xl border border-[#E2E8E0] bg-white shadow-2xs">
          <table className="w-full text-left text-[11px] sm:text-xs border-collapse text-slate-900">
            <thead>
              <tr className="bg-[#F3F5F1] border-b border-[#E2E8E0] text-[#0D2E14] font-extrabold">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2.5 py-1.5 whitespace-nowrap">
                    {renderInlineSpans(h, false)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-emerald-50/40">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 font-medium text-slate-800">
                      {renderInlineSpans(cell, false)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 2. Headings (### Heading)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div
          key={`h_${i}`}
          className={`font-extrabold mt-2 mb-1 text-xs sm:text-sm ${isUserBubble ? 'text-white' : 'text-[#0D2E14]'}`}
        >
          {renderInlineSpans(headingMatch[2], isUserBubble)}
        </div>
      );
      i++;
      continue;
    }

    // 3. Bullet or Numbered List Items
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      const listItems: Array<{ prefix: string; content: string }> = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^([-*•]|\d+\.)\s+(.+)$/);
        if (!m) break;
        listItems.push({ prefix: /^\d+\./.test(m[1]) ? m[1] : '•', content: m[2] });
        i++;
      }
      blocks.push(
        <ul key={`ul_${i}`} className="my-1.5 space-y-1">
          {listItems.map((li, idx) => (
            <li key={idx} className="flex items-start gap-1.5 leading-snug">
              <span className={`font-extrabold flex-shrink-0 ${isUserBubble ? 'text-[#93E044]' : 'text-emerald-700'}`}>
                {li.prefix}
              </span>
              <span className="min-w-0 flex-1">{renderInlineSpans(li.content, isUserBubble)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 4. Empty Line spacer
    if (!trimmed) {
      blocks.push(<div key={`sp_${i}`} className="h-1.5" />);
      i++;
      continue;
    }

    // 5. Standard paragraph line
    blocks.push(
      <div key={`p_${i}`} className="leading-relaxed break-words">
        {renderInlineSpans(line, isUserBubble)}
      </div>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

// Single Transaction Confirmation Card (Spelling & Details Editor)
const InlineTransactionEditor: React.FC<{ item: Transaction; onConfirmed?: () => void }> = ({ item, onConfirmed }) => {
  const { updateTransaction, deleteTransaction, currentUser } = useFinance();
  const partnerName = (currentUser?.name || '').toLowerCase().includes('sarthak') ? 'Praveen' : 'Sarthak';
  const [title, setTitle] = useState(item.title === 'Reason Missing' ? '' : item.title);
  const [amount, setAmount] = useState(String(item.amount || ''));
  const [type, setType] = useState<Transaction['type']>(item.type || 'expense');
  const [notes, setNotes] = useState(item.notes || '');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [isDiscarded, setIsDiscarded] = useState(false);

  if (isDiscarded || isConfirmed) return null;

  const handleConfirm = (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsedAmt = parseSafeAmount(amount);
    if (parsedAmt <= 0) return;
    setIsConfirmed(true);
    const cleanTitle =
      title.trim() ||
      (type === 'income' ? 'Revenue' : type === 'lent' ? 'Lent Money' : type === 'borrowed' ? 'Borrowed Money' : 'Expense');
    updateTransaction(item.id, {
      title: cleanTitle,
      shortDisplayTitle: cleanTitle,
      amount: parsedAmt,
      type,
      notes: notes.trim() || undefined,
      isPending: false
    });
    onConfirmed?.();
  };

  const handleDiscard = () => {
    setIsDiscarded(true);
    deleteTransaction(item.id);
  };

  const getTypeStyle = (t: string) => {
    switch (t) {
      case 'income':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'lent':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'borrowed':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      default:
        return 'bg-red-100 text-red-800 border-red-200';
    }
  };

  return (
    <form
      onSubmit={handleConfirm}
      className="mt-2.5 p-3 bg-white rounded-xl border border-amber-200/90 shadow-xs space-y-2.5 text-left text-gray-900 font-outfit animate-fadeIn max-w-full"
    >
      <div className="flex items-center justify-between gap-2 border-b border-amber-100 pb-1.5">
        <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1">✏️ Verify & Edit Entry</span>
        <span className="text-[9px] text-gray-500 font-semibold flex-shrink-0">
          {formatGlobalDate(item.date || item.timestamp)}
        </span>
      </div>

      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider block mb-0.5">
              Entry Type
            </label>
            <select
              value={type}
              onChange={e => setType(e.target.value as Transaction['type'])}
              className={`w-full text-xs font-bold rounded-lg p-2 outline-none border cursor-pointer ${getTypeStyle(type)}`}
            >
              <option value="expense">Spent 🔴</option>
              <option value="income">Income 🟢</option>
              <option value="lent">Lent to {partnerName} 🤝 (100%)</option>
              <option value="borrowed">Borrowed from {partnerName} 🤝 (100%)</option>
            </select>
          </div>

          <div>
            <label className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider block mb-0.5">
              Amount (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="e.g. 13,000"
              className="w-full bg-slate-50 border border-gray-200 text-xs font-bold text-emerald-700 rounded-lg p-2 outline-none focus:border-emerald-600 transition-all text-center"
            />
          </div>
        </div>

        <div>
          <label className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider block mb-0.5">Title</label>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Edit title or correct spelling..."
            className="w-full bg-slate-50 border border-gray-200 text-xs font-semibold text-gray-900 rounded-lg p-2 outline-none focus:border-emerald-600 transition-all"
          />
        </div>

        <div>
          <label className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider block mb-0.5">
            Notes / Remark (Optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Add note or remark..."
            className="w-full bg-slate-50 border border-gray-200 text-xs text-gray-700 rounded-lg p-1.5 outline-none focus:border-emerald-600 transition-all placeholder-gray-400"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            className="flex-1 py-1.5 px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 shadow-2xs active:scale-95 transition-all cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Confirm & Add</span>
          </button>
          <button
            type="button"
            onClick={handleDiscard}
            className="py-1.5 px-2.5 border border-gray-200 text-gray-500 hover:text-red-600 rounded-lg text-xs font-medium hover:bg-red-50 transition-colors cursor-pointer"
          >
            Discard
          </button>
        </div>
      </div>
    </form>
  );
};

// Multi-Row Editable Form (stays mounted even when user deletes rows down to 1 so typed edits on remaining row are NEVER lost!)
const MultiInlineTransactionEditor: React.FC<{ items: Transaction[]; onConfirmed?: () => void }> = ({
  items,
  onConfirmed
}) => {
  const { confirmPendingItemsBatch, deleteTransaction, currentUser } = useFinance();
  const partnerName = (currentUser?.name || '').toLowerCase().includes('sarthak') ? 'Praveen' : 'Sarthak';
  const [drafts, setDrafts] = useState<Transaction[]>(items);
  const [isConfirmed, setIsConfirmed] = useState(false);

  const handleUpdate = (id: string, field: 'title' | 'amount' | 'type' | 'notes', value: any) => {
    setDrafts(prev => prev.map(item => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const handleDeleteRow = (id: string) => {
    deleteTransaction(id);
    setDrafts(prev => prev.filter(item => item.id !== id));
  };

  const handleConfirmAll = (e?: React.FormEvent) => {
    e?.preventDefault();
    const ready = drafts
      .map(item => {
        const cleanTitle =
          item.title.trim() ||
          (item.type === 'income'
            ? 'Revenue'
            : item.type === 'lent'
              ? 'Lent Money'
              : item.type === 'borrowed'
                ? 'Borrowed Money'
                : 'Expense');
        return {
          ...item,
          title: cleanTitle,
          shortDisplayTitle: cleanTitle,
          amount: parseSafeAmount(item.amount),
          notes: item.notes?.trim() || undefined,
          isPending: false
        };
      })
      .filter(item => item.amount > 0);
    if (!ready.length) return;
    setIsConfirmed(true);
    confirmPendingItemsBatch(ready);
    onConfirmed?.();
  };

  const handleDiscardAll = () => {
    setIsConfirmed(true);
    drafts.forEach(d => deleteTransaction(d.id));
    setDrafts([]);
  };

  const getTypeStyle = (t: string) => {
    switch (t) {
      case 'income':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'lent':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'borrowed':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      default:
        return 'bg-red-100 text-red-800 border-red-200';
    }
  };

  if (isConfirmed || drafts.length === 0) return null;

  return (
    <form
      onSubmit={handleConfirmAll}
      className="mt-2.5 p-3 bg-white rounded-2xl border border-amber-200/90 shadow-xs space-y-3 text-left text-gray-900 font-outfit animate-fadeIn max-w-full overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-amber-100 pb-2">
        <span className="text-xs font-extrabold text-amber-800 flex items-center gap-1.5">
          ✏️ Verify {drafts.length === 1 ? 'Entry' : `All ${drafts.length} Entries`} Below
        </span>
      </div>

      <div className="space-y-2.5">
        {drafts.map((row, idx) => (
          <div key={row.id} className="p-2.5 bg-slate-50 border border-gray-200/90 rounded-xl space-y-2 overflow-hidden">
            <div className="flex items-center gap-1.5 justify-between w-full min-w-0">
              <span className="text-[11px] font-black text-slate-800 bg-slate-200/80 px-1.5 py-0.5 rounded-md flex-shrink-0">
                #{idx + 1}
              </span>

              <select
                value={row.type || 'expense'}
                onChange={e => handleUpdate(row.id, 'type', e.target.value)}
                className={`text-[10px] font-extrabold rounded-lg px-1.5 py-1 outline-none border cursor-pointer flex-1 min-w-0 max-w-[105px] ${getTypeStyle(row.type || 'expense')}`}
              >
                <option value="expense">Spent 🔴</option>
                <option value="income">Income 🟢</option>
                <option value="lent">Lent to {partnerName} 🤝 (100%)</option>
                <option value="borrowed">Borrowed from {partnerName} 🤝 (100%)</option>
              </select>

              <div className="flex items-center justify-center gap-0.5 bg-white border border-gray-200 rounded-lg px-1.5 py-0.5 flex-1 min-w-0 max-w-[95px]">
                <span className="text-xs font-bold text-gray-400 flex-shrink-0">₹</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={row.amount}
                  onChange={e => handleUpdate(row.id, 'amount', e.target.value)}
                  placeholder="0"
                  className="w-full text-xs font-black text-emerald-700 outline-none text-center bg-transparent"
                />
              </div>

              <button
                type="button"
                onClick={() => handleDeleteRow(row.id)}
                className="p-1.5 text-red-500 hover:text-red-700 rounded-lg hover:bg-red-50 flex-shrink-0 transition-colors cursor-pointer"
                title="Remove entry"
              >
                <Trash2 className="w-4 h-4 text-red-500" />
              </button>
            </div>

            <div className="space-y-1 pt-0.5">
              <input
                type="text"
                value={row.title === 'Reason Missing' ? '' : row.title}
                onChange={e => handleUpdate(row.id, 'title', e.target.value)}
                placeholder="Title / description..."
                className="w-full text-xs font-semibold text-gray-900 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-emerald-600 shadow-2xs"
              />

              <input
                type="text"
                value={row.notes || ''}
                onChange={e => handleUpdate(row.id, 'notes', e.target.value)}
                placeholder="+ Add optional note or remark..."
                className="w-full text-[10px] text-gray-600 bg-white/70 border border-gray-200/80 rounded-lg px-2.5 py-1 outline-none focus:border-emerald-600 placeholder-gray-400"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          className="flex-1 py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>Confirm & Add</span>
        </button>
        <button
          type="button"
          onClick={handleDiscardAll}
          className="py-2 px-3 border border-gray-200 text-gray-500 hover:text-red-600 rounded-xl text-xs font-medium hover:bg-red-50 transition-colors flex-shrink-0 cursor-pointer"
        >
          Discard All
        </button>
      </div>
    </form>
  );
};

export const ChatMessageItem: React.FC<Props> = ({ message }) => {
  const { settings, transactions, currentUser, accountMode } = useFinance();
  const [avatarError, setAvatarError] = useState(false);
  const [isLocallyConfirmed, setIsLocallyConfirmed] = useState(false);
  const isUser = message.sender === 'user';

  const isOwnMessage = !message.userId || !currentUser?.id || message.userId === currentUser.id;
  const messagePending = isOwnMessage ? message.pendingReviewItems || [] : [];
  const wasInitiallyMulti = messagePending.length > 1;

  const pendingItems = isLocallyConfirmed
    ? []
    : messagePending.filter(item => {
        if (item.userId && currentUser?.id && item.userId !== currentUser.id) return false;
        const liveTx = transactions.find(t => t.id === item.id);
        if (liveTx) return liveTx.isPending === true;
        return item.isPending === true;
      });

  const formatTime = (ts: any) => {
    const numericTs = typeof ts === 'string' ? parseInt(ts, 10) : ts;
    const date = new Date(numericTs);
    return isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const customAvatarUrl = isUser ? settings.userAvatarUrl : settings.botAvatarUrl;

  const fontSizeClass =
    settings.fontSize === 'sm'
      ? 'text-[11px] leading-snug'
      : settings.fontSize === 'lg'
        ? 'text-sm sm:text-base leading-relaxed'
        : 'text-xs sm:text-sm leading-relaxed';

  const sizeClasses =
    settings.chatBubbleSize === 'compact'
      ? { container: 'my-1.5 gap-1.5', bubble: 'px-3 py-1.5 rounded-xl' }
      : settings.chatBubbleSize === 'spacious'
        ? { container: 'my-5 gap-3.5', bubble: 'px-5 py-4 rounded-3xl' }
        : { container: 'my-3.5 gap-2.5', bubble: 'px-4 py-3 rounded-2xl' };

  let bubbleStyleClass = '';
  if (isUser) {
    if (settings.chatBubbleStyle === 'glass') {
      bubbleStyleClass = 'bg-[#0D2E14]/90 backdrop-blur-xs text-white rounded-tr-2xs border border-white/20 shadow-xs';
    } else if (settings.chatBubbleStyle === 'bordered') {
      bubbleStyleClass = 'bg-transparent border border-[#0D2E14] text-slate-900 rounded-tr-2xs';
    } else {
      bubbleStyleClass = 'bg-[#0D2E14] text-white rounded-tr-2xs shadow-xs';
    }
  } else {
    if (settings.chatBubbleStyle === 'glass') {
      bubbleStyleClass = 'bg-white/90 backdrop-blur-xs border border-slate-200 text-slate-900 rounded-tl-2xs shadow-xs';
    } else if (settings.chatBubbleStyle === 'bordered') {
      bubbleStyleClass = 'bg-white border-2 border-slate-200 text-slate-900 rounded-tl-2xs';
    } else {
      bubbleStyleClass = 'bg-white border border-[#E2E8E0] text-slate-900 rounded-tl-2xs shadow-2xs';
    }
  }

  return (
    <div className={`flex items-start max-w-2xl mx-auto w-full ${isUser ? 'flex-row-reverse' : 'flex-row'} ${sizeClasses.container}`}>
      {customAvatarUrl && !avatarError ? (
        <img
          src={customAvatarUrl}
          alt={isUser ? 'User' : 'Assistant'}
          className="w-8 h-8 rounded-full object-cover flex-shrink-0 shadow-2xs border border-gray-200"
          onError={() => setAvatarError(true)}
        />
      ) : (
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0 shadow-2xs ${
            isUser ? 'bg-accent-lime text-accent-primary' : 'bg-accent-primary text-white'
          }`}
        >
          {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
        </div>
      )}

      <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} max-w-[90%] sm:max-w-[82%] min-w-0`}>
        {isUser && message.senderName && (
          <span className="text-[9px] font-black text-emerald-800 mb-0.5 px-2 py-0.5 bg-emerald-50 rounded-full border border-emerald-200">
            👤 {message.senderName}
          </span>
        )}
        <div className={`font-outfit shadow-2xs ${fontSizeClass} ${sizeClasses.bubble} ${bubbleStyleClass} w-full max-w-full overflow-hidden`}>
          {renderRichMarkdown(message.text, isUser && settings.chatBubbleStyle !== 'bordered')}

          {pendingItems.length === 1 && !wasInitiallyMulti && (
            <InlineTransactionEditor item={pendingItems[0]} onConfirmed={() => setIsLocallyConfirmed(true)} />
          )}

          {pendingItems.length >= 1 && wasInitiallyMulti && (
            <MultiInlineTransactionEditor items={pendingItems} onConfirmed={() => setIsLocallyConfirmed(true)} />
          )}

          {message.pendingReviewItems && message.pendingReviewItems.length > 0 && pendingItems.length === 0 && (
            <div className="mt-2.5 p-2 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-left animate-fadeIn">
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-[11px] font-black text-emerald-900 block">✅ Saved to Passbook!</span>
                <span className="text-[10px] text-emerald-700 font-medium block">
                  {message.pendingReviewItems.length}{' '}
                  {message.pendingReviewItems.length === 1 ? 'entry' : 'entries'} confirmed by{' '}
                  {message.pendingReviewItems[0]?.enteredBy || message.senderName || currentUser?.name || 'Praveen'} (
                  {accountMode === 'business' ? 'Business Account' : 'Personal Account'})
                </span>
              </div>
            </div>
          )}

          {message.actionSummary && (
            <div className="mt-2 pt-2 border-t border-gray-200/40 flex items-center gap-1.5 text-[11px] font-bold text-emerald-600">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{message.actionSummary}</span>
            </div>
          )}
        </div>

        <span className="text-[10px] text-gray-400 font-medium mt-1 px-1">{formatTime(message.timestamp)}</span>
      </div>
    </div>
  );
};
