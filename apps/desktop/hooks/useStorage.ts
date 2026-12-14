import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ipc } from '../ipc/client';

export const storageStatusKey = ['storage', 'status'] as const;

export type StorageStatus = Awaited<ReturnType<typeof ipc.storage.getStatus>>;

const UNSUPPORTED: StorageStatus = {
  supported: false,
  dataDir: '',
  defaultDir: '',
  configured: true,
  isDefault: true,
};

export const useStorageStatusQuery = () => {
  return useQuery({
    queryKey: storageStatusKey,
    // Runtimes without a local data folder (web, older backends) hide the feature
    // rather than blocking the app.
    queryFn: async () => {
      try {
        return await ipc.storage.getStatus();
      } catch {
        return UNSUPPORTED;
      }
    },
    staleTime: Infinity,
  });
};

export const useKeepCurrentStorageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => ipc.storage.keepCurrent(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storageStatusKey }),
  });
};
