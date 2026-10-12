import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** "← Back to Sales" link for the top of an add/edit page. */
export function BackLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "-ml-2 mb-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        className
      )}
    >
      <ArrowLeft size={16} />
      {children}
    </Link>
  );
}

/** Outline button-styled link, shown next to the submit button (e.g. after a save, or as "Cancel"). */
export function BackButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-transparent px-4 text-sm font-medium transition-colors hover:bg-muted"
    >
      <ArrowLeft size={15} />
      {children}
    </Link>
  );
}
