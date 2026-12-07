import { redirect } from 'next/navigation';

/** The Search tab was removed: Explore has the map and the category chips. Old /search links go there. */
export default function SearchPage() {
  redirect('/');
}
