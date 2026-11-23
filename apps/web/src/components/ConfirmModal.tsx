import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

// MWG D4: native <dialog> gives us focus trapping, Escape-to-close and top-layer
// rendering for free — no manual backdrop, no focus-trap library, no z-index wars.
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  isDanger = true,
  onConfirm,
  onClose
}) => {
  const ref = React.useRef<HTMLDialogElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (isOpen && !el.open) el.showModal();
    else if (!isOpen && el.open) el.close();
  }, [isOpen]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto rounded-xl border border-[#E4E0D6] bg-white p-5 shadow-2xl backdrop:bg-[#14213D]/50 backdrop:backdrop-blur-xs"
    >
      <div className="max-w-sm w-full space-y-4">
        <div className="flex items-start gap-3.5">
          {isDanger ? (
            <div className="w-9 h-9 rounded-full bg-[#FBE1DE] text-[#C4433A] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-full bg-[#DCF0EF] text-[#0F8B8D] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
          )}
          <div>
            <h3 className="text-sm font-bold text-[#14213D]">{title}</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed mt-1">{message}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E4E0D6]">
          <button
            onClick={onClose}
            className="btn btn-sm btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`btn btn-sm ${isDanger ? 'btn-danger' : 'btn-primary'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
};
