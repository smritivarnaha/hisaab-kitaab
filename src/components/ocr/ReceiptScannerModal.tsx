import React, { useState, useRef, useEffect } from 'react';
import { useFinance } from '../../context/FinanceContext';
import { processReceiptImage } from '../../services/ocr/ocrService';
import { ReceiptData } from '../../types/finance';
import { getLocalISODate, parseSafeAmount } from '../../utils/dateUtils';
import { Camera, Upload, Check, RefreshCw, X } from 'lucide-react';

interface Props {
  onClose: () => void;
}

export const ReceiptScannerModal: React.FC<Props> = ({ onClose }) => {
  const { addTransaction, settings, currentUser } = useFinance();
  const [isScanning, setIsScanning] = useState(false);
  const [ocrData, setOcrData] = useState<ReceiptData | null>(null);
  const [editMerchant, setEditMerchant] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editType, setEditType] = useState<'expense' | 'income'>('expense');
  const [scanError, setScanError] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);

  const stopCameraTracks = () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach(track => {
      try {
        track.stop();
      } catch {}
    });
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraTracks();
    };
  }, []);

  const handleCloseModal = () => {
    stopCameraTracks();
    onClose();
  };

  const runOcrOnFile = async (file: File) => {
    setScanError(null);
    setIsScanning(true);
    try {
      const data = await processReceiptImage(file, settings.apiKey, currentUser?.id);
      setOcrData(data);
      setEditMerchant(data.merchant);
      setEditAmount(String(data.totalAmount));
      setEditType(data.type === 'income' ? 'income' : 'expense');
    } catch (err: any) {
      setScanError(err?.message || 'Could not extract receipt details. Enter manually below.');
      const fallback: ReceiptData = {
        merchant: '',
        date: getLocalISODate(),
        totalAmount: 0,
        type: 'expense',
        confidence: 70,
        items: [{ name: 'Receipt Item', price: 0, category: 'Others' }]
      };
      setOcrData(fallback);
      setEditMerchant('');
      setEditAmount('');
      setEditType('expense');
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImagePreview(URL.createObjectURL(file));
    await runOcrOnFile(file);
  };

  const handleStartCamera = async () => {
    try {
      setScanError(null);
      setIsCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setIsCameraActive(false);
      setScanError('Camera permission denied. Please allow camera access or upload an image.');
    }
  };

  const handleCaptureCamera = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(async blob => {
      if (!blob) return;
      const file = new File([blob], 'camera_receipt.jpg', { type: 'image/jpeg' });
      setImagePreview(URL.createObjectURL(file));
      stopCameraTracks();
      setIsCameraActive(false);
      await runOcrOnFile(file);
    }, 'image/jpeg');
  };

  const handleSaveReceipt = () => {
    if (!ocrData) return;
    const finalAmount = parseSafeAmount(editAmount);
    if (finalAmount <= 0) {
      setScanError('Please enter a valid rupee amount greater than 0.');
      return;
    }
    const cleanMerchant = editMerchant.trim() || (editType === 'income' ? 'Scanned Payment' : 'Receipt Expense');

    addTransaction({
      id: `tx_ocr_${Date.now()}`,
      amount: finalAmount,
      currency: '₹',
      type: editType,
      category: ocrData.items[0]?.category || 'Others',
      title: cleanMerchant,
      shortDisplayTitle: cleanMerchant,
      merchant: cleanMerchant,
      paymentMethod: 'UPI',
      date: ocrData.date || getLocalISODate(),
      timestamp: Date.now(),
      confidenceScore: ocrData.confidence,
      rawInput: `OCR Receipt: ${cleanMerchant}`,
      notes: undefined,
      isPending: false
    });

    handleCloseModal();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 font-outfit">
      <div className="bg-[#F3F5F1] w-full max-w-md rounded-3xl border border-[#E2E8E0] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-4 py-3 bg-white border-b border-[#E2E8E0] text-[#0D2E14] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#0D2E14] flex items-center justify-center">
              <Camera className="w-4 h-4 text-[#93E044]" />
            </div>
            <h3 className="font-extrabold text-sm text-[#0D2E14]">Receipt & Screenshot Scanner</h3>
          </div>
          <button onClick={handleCloseModal} className="text-gray-400 hover:text-[#0D2E14] p-1 rounded-full hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto">
          {scanError && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
              {scanError}
            </div>
          )}

          {!imagePreview && !isCameraActive && (
            <div className="space-y-3 text-center">
              <button
                type="button"
                onClick={handleStartCamera}
                className="w-full py-8 border-2 border-dashed border-[#0D2E14]/40 bg-white rounded-2xl flex flex-col items-center justify-center gap-2 hover:bg-[#E4ECE2] transition-colors cursor-pointer"
              >
                <Camera className="w-8 h-8 text-[#0D2E14]" />
                <span className="text-xs font-black text-[#0D2E14]">Open Camera Viewfinder</span>
              </button>

              <div className="text-xs font-bold text-gray-400 uppercase tracking-widest">- OR -</div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3 bg-white border border-[#E2E8E0] rounded-xl text-xs font-extrabold text-[#0D2E14] flex items-center justify-center gap-2 hover:bg-[#E4ECE2] cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Bill or UPI Screenshot
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          )}

          {isCameraActive && (
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-3/4 flex items-center justify-center">
              <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
              <div className="absolute inset-8 border-2 border-dashed border-[#93E044] rounded-2xl pointer-events-none flex items-center justify-center">
                <span className="text-[10px] font-bold text-white bg-black/60 px-2 py-1 rounded">Align Bill / Screenshot</span>
              </div>
              <button
                type="button"
                onClick={handleCaptureCamera}
                className="absolute bottom-4 left-1/2 -translate-x-1/2 px-6 py-2.5 rounded-full bg-[#93E044] text-[#0D2E14] font-black text-xs shadow-lg active:scale-95 cursor-pointer"
              >
                Snap Receipt
              </button>
            </div>
          )}

          {imagePreview && (
            <div className="space-y-3">
              <img src={imagePreview} alt="Receipt preview" className="w-full h-44 object-contain bg-white rounded-2xl border border-[#E2E8E0]" />

              {isScanning && (
                <div className="p-4 bg-white rounded-2xl border border-[#E2E8E0] flex items-center justify-center gap-2 text-xs font-bold text-[#0D2E14] animate-pulse">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#0D2E14]" />
                  <span>Gemini 3.8 Vision is reading receipt...</span>
                </div>
              )}

              {ocrData && !isScanning && (
                <div className="p-3.5 bg-white rounded-2xl border border-[#E2E8E0] space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-1.5 bg-[#F3F5F1] p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setEditType('expense')}
                      className={`py-1.5 rounded-lg font-extrabold text-xs cursor-pointer ${
                        editType === 'expense' ? 'bg-[#D93025] text-white' : 'text-gray-600'
                      }`}
                    >
                      Spent 🔴
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditType('income')}
                      className={`py-1.5 rounded-lg font-extrabold text-xs cursor-pointer ${
                        editType === 'income' ? 'bg-green-700 text-white' : 'text-gray-600'
                      }`}
                    >
                      Income 🟢
                    </button>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-0.5">Title / Merchant</label>
                    <input
                      type="text"
                      value={editMerchant}
                      onChange={e => setEditMerchant(e.target.value)}
                      placeholder="Merchant or client name..."
                      className="w-full bg-[#F3F5F1] border border-[#E2E8E0] rounded-xl px-3 py-2 text-xs font-bold text-[#0D2E14] outline-none focus:border-[#0D2E14]"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-0.5">Amount (₹)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editAmount}
                      onChange={e => setEditAmount(e.target.value)}
                      placeholder="e.g. 1,450"
                      className="w-full bg-[#F3F5F1] border border-[#E2E8E0] rounded-xl px-3 py-2 text-sm font-extrabold text-[#0D2E14] outline-none focus:border-[#0D2E14]"
                    />
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setImagePreview(null);
                        setOcrData(null);
                        setScanError(null);
                      }}
                      className="px-3 py-2.5 rounded-xl border border-[#E2E8E0] text-gray-600 font-bold text-xs hover:bg-gray-50 cursor-pointer"
                    >
                      Retake
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveReceipt}
                      className="flex-1 py-2.5 rounded-xl bg-[#0D2E14] hover:bg-black text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Check className="w-4 h-4 text-[#93E044]" />
                      <span>Save to Passbook</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
