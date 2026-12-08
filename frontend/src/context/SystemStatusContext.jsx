import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { useApolloClient, useQuery } from '@apollo/client';
import { GET_SYSTEM_STATUS } from '../graphql/queries.js';

const SystemStatusContext = createContext(null);

export function SystemStatusProvider({ children }) {
  const client = useApolloClient();
  const prevStatusRef = useRef(null);

  const { data } = useQuery(GET_SYSTEM_STATUS, {
    pollInterval: 2500,
    fetchPolicy: 'network-only',
  });

  const status = data?.systemStatus?.status ?? 'INITIALIZING';
  const progress =
    typeof data?.systemStatus?.progress === 'number' ? data.systemStatus.progress : null;
  const stageDetail = data?.systemStatus?.stageDetail ?? null;
  const isReady = status === 'READY';
  const isColdStart = Boolean(data?.systemStatus && status !== 'READY');

  // Reconsulta queries activas al pasar de arranque en frío a READY.
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    if (prevStatus && prevStatus !== 'READY' && status === 'READY') {
      client.refetchQueries({ include: 'active' }).catch(() => {});
    }
    if (data?.systemStatus?.status) {
      prevStatusRef.current = data.systemStatus.status;
    }
  }, [status, data, client]);

  const value = useMemo(
    () => ({
      status,
      progress,
      stageDetail,
      isReady,
      isColdStart,
    }),
    [status, progress, stageDetail, isReady, isColdStart]
  );

  return (
    <SystemStatusContext.Provider value={value}>
      {children}
    </SystemStatusContext.Provider>
  );
}

export function useSystemStatus() {
  const ctx = useContext(SystemStatusContext);
  if (!ctx) {
    throw new Error('useSystemStatus debe utilizarse dentro de SystemStatusProvider');
  }
  return ctx;
}
