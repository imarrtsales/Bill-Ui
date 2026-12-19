import Link from 'next/link';
import { SearchX } from 'lucide-react';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-5">
      <div className="card max-w-md p-6 text-center">
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
          <SearchX aria-hidden="true" size={20} />
        </span>
        <h1 className="text-base font-bold">Page not found</h1>
        <p className="mt-1 text-sm leading-6 text-slate-600">The page you opened does not exist or has moved.</p>
        <div className="mt-4 flex justify-center">
          <Link href="/dashboard" className="btn-primary">
            Go to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
