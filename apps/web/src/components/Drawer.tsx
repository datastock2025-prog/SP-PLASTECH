import React from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}

// MWG D4: native <dialog> gives us focus trapping, Escape-to-close and top-layer
// rendering for free — no manual backdrop, no focus-trap library, no z-index wars.
export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  title,
  onClose,
  children,
  footer,
  width = 'max-w-[500px]'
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
      className="fixed inset-0 z-50 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-[#14213D]/40 backdrop:backdrop-blur-xs"
    >
      <div className="flex h-full justify-end pl-0 sm:pl-10">
        <div className={`w-screen ${width} bg-white shadow-2xl flex flex-col`}>
          {/* Header */}
          <div className="px-5 py-4 border-b border-[#E4E0D6] flex items-center justify-between shrink-0">
            <h3 className="text-[15px] font-bold text-[#14213D] tracking-tight">{title}</h3>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[#6B7280] hover:bg-[#F6F4EF] hover:text-[#14213D] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {children}
          </div>

          {/* Footer */}
          {footer && (
            <div className="px-5 py-3.5 border-t border-[#E4E0D6] bg-[#FAFAF8] flex items-center justify-between shrink-0 gap-3">
              {footer}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
