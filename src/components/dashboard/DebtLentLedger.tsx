import React from 'react';
import { Transaction } from '../../types/finance';
import { UserCheck, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { formatGlobalDate, parseSafeAmount } from '../../utils/dateUtils';

interface Props {
  transactions: Transaction[];
  onSettle?: (id: string) => void;
}

export const DebtLentLedger: React.FC<Props> = ({ transactions, onSettle }) => {
  // Strictly filter out business mode & settled loans; only count genuine 'lent' and 'borrowed' entries
  const personalTx = transactions.filter(
    t => !t.isPending && t.mode !== 'business' && !(t.notes || '').includes('[Settled]')
  );
  const lentItems = personalTx.filter(t => t.type === 'lent');
  const borrowedItems = personalTx.filter(t => t.type === 'borrowed');

  const totalLent = lentItems.reduce((sum, t) => sum + parseSafeAmount(t.amount), 0);
  const totalBorrowed = borrowedItems.reduce((sum, t) => sum + parseSafeAmount(t.amount), 0);

  return (
    <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#E2E8E0] space-y-3.5 font-outfit shadow-2xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[#F3F5F1] text-[#0D2E14] flex items-center justify-center font-bold text-xs border border-[#E2E8E0]">
            <UserCheck className="w-3.5 h-3.5 text-[#0D2E14]" />
          </div>
          <div>
            <h3 className="font-bold text-[#0D2E14] text-sm">Friends & Loans Ledger</h3>
            <span className="text-[10px] text-gray-500 font-medium">Who owes you & what you owe</span>
          </div>
        </div>
      </div>

      {/* Clean Unified Summary Cards */}
      <div className="grid grid-cols-2 gap-2">
        <div className="p-3 rounded-2xl bg-[#FAFCF9] border border-[#E2E8E0]">
          <span className="text-[10px] font-bold text-gray-500 uppercase block">You Lent Out</span>
          <span className="text-sm sm:text-base font-bold text-green-700 block mt-0.5">
            ₹{totalLent.toLocaleString('en-IN')}
          </span>
          <span className="text-[10px] text-gray-500 font-medium">Pending collection</span>
        </div>

        <div className="p-3 rounded-2xl bg-[#FAFCF9] border border-[#E2E8E0]">
          <span className="text-[10px] font-bold text-gray-500 uppercase block">You Borrowed</span>
          <span className="text-sm sm:text-base font-bold text-[#0D2E14] block mt-0.5">
            ₹{totalBorrowed.toLocaleString('en-IN')}
          </span>
          <span className="text-[10px] text-gray-500 font-medium">To be paid back</span>
        </div>
      </div>

      {/* Item List */}
      <div className="space-y-2 max-h-56 overflow-y-auto no-scrollbar">
        {lentItems.map(item => (
          <div key={item.id} className="p-2.5 rounded-2xl bg-[#FAFCF9] border border-[#E2E8E0] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowUpRight className="w-3.5 h-3.5 text-green-700 flex-shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-[#0D2E14] block text-xs truncate">
                  {item.person || item.title || 'Friend'} owes you
                </span>
                <span className="text-[10px] text-gray-500 font-semibold">{formatGlobalDate(item.date || item.timestamp)}</span>
              </div>
            </div>
            <div className="text-right flex-shrink-0 ml-2">
              <span className="font-bold text-green-700 block text-xs">
                ₹{parseSafeAmount(item.amount).toLocaleString('en-IN')}
              </span>
              {onSettle && (
                <button
                  type="button"
                  onClick={() => onSettle(item.id)}
                  className="text-[10px] font-bold text-blue-600 hover:underline mt-0.5 block cursor-pointer"
                >
                  Mark Settled
                </button>
              )}
            </div>
          </div>
        ))}

        {borrowedItems.map(item => (
          <div key={item.id} className="p-2.5 rounded-2xl bg-[#FAFCF9] border border-[#E2E8E0] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowDownLeft className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-[#0D2E14] block text-xs truncate">
                  You owe {item.person || item.title || 'Friend'}
                </span>
                <span className="text-[10px] text-gray-500 font-semibold">{formatGlobalDate(item.date || item.timestamp)}</span>
              </div>
            </div>
            <div className="text-right flex-shrink-0 ml-2">
              <span className="font-bold text-[#0D2E14] block text-xs">
                ₹{parseSafeAmount(item.amount).toLocaleString('en-IN')}
              </span>
              {onSettle && (
                <button
                  type="button"
                  onClick={() => onSettle(item.id)}
                  className="text-[10px] font-bold text-blue-600 hover:underline mt-0.5 block cursor-pointer"
                >
                  Mark Settled
                </button>
              )}
            </div>
          </div>
        ))}

        {lentItems.length === 0 && borrowedItems.length === 0 && (
          <p className="text-xs text-gray-500 italic text-center py-2 font-medium">No pending loan or debt records.</p>
        )}
      </div>
    </div>
  );
};
