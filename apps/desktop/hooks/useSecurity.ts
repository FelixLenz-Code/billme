import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ipc } from '../ipc/client';

export const securityStatusKey = ['security', 'status'] as const;

export type SecurityStatus = Awaited<ReturnType<typeof ipc.security.getStatus>>;

const UNSUPPORTED: SecurityStatus = { supported: false, encrypted: false, locked: false, askOnStart: false };

export const useSecurityStatusQuery = () =>
  useQuery({
    queryKey: securityStatusKey,
    queryFn: async () => {
      try {
        return await ipc.security.getStatus();
      } catch {
        return UNSUPPORTED;
      }
    },
    staleTime: Infinity,
  });

export const useUnlockMutation = () =>
  useMutation({
    mutationFn: (vars: { password: string; remember: boolean }) => ipc.security.unlock(vars),
  });

export const useEnableEncryptionMutation = () =>
  useMutation({ mutationFn: (vars: { password: string; askOnStart: boolean }) => ipc.security.enable(vars) });

export const useSetAskOnStartMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { enabled: boolean }) => ipc.security.setAskOnStart(vars),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: securityStatusKey }),
  });
};

export const useChangePasswordMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { current: string; next: string }) => ipc.security.changePassword(vars),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: securityStatusKey }),
  });
};
