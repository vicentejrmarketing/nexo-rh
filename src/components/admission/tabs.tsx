import Link from "next/link";
import { cn } from "@/components/ui";

/** Abas da área de contratados. */
export function HiresTabs({ active }: { active: "lista" | "pastas" }) {
  const tabs = [
    { key: "lista", href: "/contratados", label: "Contratados" },
    { key: "pastas", href: "/contratados/pastas", label: "Pastas dos colaboradores" },
  ] as const;
  return (
    <nav className="mb-4 flex gap-1 border-b border-line" aria-label="Seções de contratados">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-3.5 py-2.5 text-[14px] font-medium", active === t.key ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
