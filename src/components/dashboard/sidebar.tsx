"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShoppingBag,
  Tags,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const links = [
  { href: "/dashboard", label: "Visão geral", icon: LayoutDashboard },
  { href: "/dashboard/ofertas", label: "Ofertas", icon: Tags },
  { href: "/dashboard/publicados", label: "Publicados", icon: CheckCircle2 },
  { href: "/dashboard/categorias", label: "Categorias", icon: FolderTree },
  { href: "/dashboard/regras", label: "Regras de busca", icon: Search },
  { href: "/dashboard/monitoramento", label: "Monitoramento", icon: Activity },
  { href: "/dashboard/configuracoes", label: "Configurações", icon: Settings },
];

export function Sidebar({ userEmail }: { userEmail: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const nav = (
    <nav className="flex flex-1 flex-col gap-1">
      {links.map(({ href, label, icon: Icon }) => {
        const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={() => setOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="border-t pt-4">
      <p className="mb-2 truncate px-3 text-xs text-muted-foreground">{userEmail}</p>
      <Button variant="ghost" className="w-full justify-start" onClick={() => signOut({ callbackUrl: "/login" })}>
        <LogOut />
        Sair
      </Button>
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2 font-semibold">
      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <ShoppingBag className="h-4 w-4" />
      </span>
      Curadoria Shopee
    </div>
  );

  return (
    <>
      {/* Mobile */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b bg-background px-4 py-3 md:hidden">
        {brand}
        <Button variant="ghost" size="icon" onClick={() => setOpen((v) => !v)} aria-label="Menu">
          {open ? <X /> : <Menu />}
        </Button>
      </header>
      {open && (
        <div className="fixed inset-x-0 top-[57px] z-40 flex flex-col gap-4 border-b bg-background p-4 shadow md:hidden">
          {nav}
          {footer}
        </div>
      )}

      {/* Desktop */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r bg-background p-4 md:flex">
        {brand}
        {nav}
        {footer}
      </aside>
    </>
  );
}
