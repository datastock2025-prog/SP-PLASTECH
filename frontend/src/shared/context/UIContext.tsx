import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

export interface DrawerState {
  isOpen: boolean;
  title: string;
  content: React.ReactNode;
  footer?: React.ReactNode;
}

export interface ConfirmState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
}

export interface UIContextValue {
  drawerState: DrawerState;
  confirmState: ConfirmState;
  toastMsg: string | null;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  closeConfirm: () => void;
  showToast: (msg: string) => void;
}

const UIContext = createContext<UIContextValue | undefined>(undefined);

export const UIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [drawerState, setDrawerState] = useState<DrawerState>({ isOpen: false, title: '', content: null });
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const openDrawer = useCallback((title: string, content: React.ReactNode, footer?: React.ReactNode) => {
    setDrawerState({ isOpen: true, title, content, footer });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const openConfirm = useCallback((title: string, message: string, onConfirm: () => void) => {
    setConfirmState({ isOpen: true, title, message, onConfirm });
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const value = useMemo(
    () => ({
      drawerState,
      confirmState,
      toastMsg,
      openDrawer,
      closeDrawer,
      openConfirm,
      closeConfirm,
      showToast,
    }),
    [drawerState, confirmState, toastMsg, openDrawer, closeDrawer, openConfirm, closeConfirm, showToast],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
};

export const useUI = (): UIContextValue => {
  const context = useContext(UIContext);
  if (!context) {
    // Graceful fallback if invoked outside UIProvider
    return {
      drawerState: { isOpen: false, title: '', content: null },
      confirmState: { isOpen: false, title: '', message: '', onConfirm: () => {} },
      toastMsg: null,
      openDrawer: () => {},
      closeDrawer: () => {},
      openConfirm: () => {},
      closeConfirm: () => {},
      showToast: (msg: string) => {
        if (typeof window !== 'undefined') {
          console.warn('[Toast outside UIProvider]:', msg);
        }
      },
    };
  }
  return context;
};

