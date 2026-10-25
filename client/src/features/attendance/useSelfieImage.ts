import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, apiBlob } from '@/lib/api';

/**
 * Foto selfie lewat fetch (JWT di header), lalu object URL untuk <img>. URL dilepas saat komponen hilang.
 * Galat yang pasti tidak akan berubah bila diulang (403, 404, 410) tidak dicoba ulang otomatis.
 */
export function useSelfieImage(selfieId: number) {
  const q = useQuery({
    queryKey: ['attendance', 'selfie', selfieId],
    queryFn: () => apiBlob(`/attendance/selfies/${selfieId}`),
    staleTime: Infinity,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && [403, 404, 410].includes(error.status)) && failureCount < 1,
  });

  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) {
      setUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(q.data);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [q.data]);

  return { url, isLoading: q.isLoading, error: q.error, refetch: q.refetch };
}
