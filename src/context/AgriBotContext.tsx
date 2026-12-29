import React, { createContext, useCallback, useContext, useState } from 'react';

export interface VoiceHarvestDraft {
  cropName?: string;
  quantityKg?: number;
  pricePerKg?: number;
  location?: string;
  harvestDate?: string;
}

interface AgriBotContextValue {
  isOpen: boolean;
  isDismissed: boolean;
  setIsOpen: (open: boolean) => void;
  setIsDismissed: (dismissed: boolean) => void;
  pendingAnnouncement: { id: number; text: string } | null;
  announceFromBot: (text: string, openPanel?: boolean) => void;
  harvestDraft: VoiceHarvestDraft | null;
  harvestModalTriggerId: number;
  openHarvestWithDraft: (draft: VoiceHarvestDraft) => void;
  clearHarvestDraft: () => void;
}

const AgriBotContext = createContext<AgriBotContextValue | undefined>(undefined);

export const AgriBotProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [pendingAnnouncement, setPendingAnnouncement] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [harvestDraft, setHarvestDraft] = useState<VoiceHarvestDraft | null>(
    null
  );
  const [harvestModalTriggerId, setHarvestModalTriggerId] = useState(0);

  const announceFromBot = useCallback((text: string, openPanel = true) => {
    setIsDismissed(false);
    if (openPanel) setIsOpen(true);
    setPendingAnnouncement({ id: Date.now(), text });
  }, []);

  const openHarvestWithDraft = useCallback((draft: VoiceHarvestDraft) => {
    setHarvestDraft(draft);
    setHarvestModalTriggerId((n) => n + 1);
  }, []);

  const clearHarvestDraft = useCallback(() => {
    setHarvestDraft(null);
  }, []);

  return (
    <AgriBotContext.Provider
      value={{
        isOpen,
        isDismissed,
        setIsOpen,
        setIsDismissed,
        pendingAnnouncement,
        announceFromBot,
        harvestDraft,
        harvestModalTriggerId,
        openHarvestWithDraft,
        clearHarvestDraft,
      }}
    >
      {children}
    </AgriBotContext.Provider>
  );
};

export function useAgriBot(): AgriBotContextValue {
  const ctx = useContext(AgriBotContext);
  if (!ctx) {
    throw new Error('useAgriBot must be used inside AgriBotProvider.');
  }
  return ctx;
}
