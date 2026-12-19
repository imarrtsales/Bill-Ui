import { redirect } from 'next/navigation';

/** Security now lives inside Settings; old links and bookmarks land there. */
export default function SecurityRedirect() {
  redirect('/settings/security');
}
