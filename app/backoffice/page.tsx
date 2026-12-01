'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function BackofficeIndexPage() {
  const router = useRouter();

  useEffect(() => {
    const saved = localStorage.getItem('upshift_session');
    if (saved) {
      try {
        const user = JSON.parse(saved);
        if (user.role === 'reviewer') {
          router.replace('/backoffice/reviewer');
          return;
        } else if (user.role === 'admin') {
          router.replace('/backoffice/sources');
          return;
        }
      } catch {}
    }
    router.replace('/backoffice/analyzer');
  }, [router]);

  return (
    <div className="flex items-center justify-center p-12 text-sm text-gray-500">
      Loading your workflow dashboard...
    </div>
  );
}
