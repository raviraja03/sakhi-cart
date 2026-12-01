import { Skeleton, TextSkeleton } from '../ui/Skeleton.jsx';

/** Placeholder for a page header while its data loads, to avoid layout jump. */
export default function HeaderSkeleton() {
  return (
    <div className="border-b border-line bg-white" aria-busy="true">
      <div className="container-page space-y-4 py-8 md:py-12">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-10 w-2/3 max-w-md" />
        <TextSkeleton lines={2} className="max-w-prose" />
      </div>
    </div>
  );
}
