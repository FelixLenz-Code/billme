import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppSettings } from '../types';
import { ipc } from '../ipc/client';
import { mergeEdits } from '../utils/mergeEdits';

const settingsKey = ['settings'] as const;

export const useSettingsQuery = () => {
  return useQuery({
    queryKey: settingsKey,
    queryFn: () => ipc.settings.get(),
  });
};

export const useSetSettingsMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    // The main process changes settings as well (number counters, last runs,
    // backup status). Only write what changed against the cached settings, so
    // an outdated copy never resets e.g. the next invoice number.
    mutationFn: async (edited: AppSettings) => {
      const base = queryClient.getQueryData<AppSettings | null>(settingsKey);
      const current = base ? await ipc.settings.get() : null;
      const settings = base && current ? mergeEdits(base, edited, current) : edited;
      await ipc.settings.set({ settings });
      return settings;
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(settingsKey, settings);
    },
  });
};
