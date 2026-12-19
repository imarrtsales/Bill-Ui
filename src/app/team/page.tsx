import { redirect } from 'next/navigation';

/** Team now lives inside Settings; old links and bookmarks land there. */
export default function TeamRedirect() {
  redirect('/settings/team');
}
