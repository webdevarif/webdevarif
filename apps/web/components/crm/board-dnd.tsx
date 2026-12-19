"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { cn } from "@kit/ui/lib/utils";

import { moveItemAction } from "@/app/(app)/dashboard/_crm/actions";

const MIME = "application/x-crm-item";

/** The part of a card you grab. The whole card follows the pointer while dragging. */
export function DragZone({ id, status, children, className }: { id: string; status: string; children: React.ReactNode; className?: string }) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MIME, JSON.stringify({ id, status }));
        e.dataTransfer.effectAllowed = "move";
        const card = (e.currentTarget as HTMLElement).closest("article");
        if (card) e.dataTransfer.setDragImage(card, 24, 24);
        card?.classList.add("opacity-60");
      }}
      onDragEnd={(e) => (e.currentTarget as HTMLElement).closest("article")?.classList.remove("opacity-60")}
      className={cn("cursor-grab active:cursor-grabbing", className)}
    >
      {children}
    </div>
  );
}

/** A board column that accepts dropped cards and changes their status. */
export function DropColumn({ status, slug, children, className }: { status: string; slug: string; children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const [over, setOver] = useState(false);
  const [, start] = useTransition();
  return (
    <section
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        const raw = e.dataTransfer.getData(MIME);
        if (!raw) return;
        e.preventDefault();
        const { id, status: from } = JSON.parse(raw) as { id: string; status: string };
        if (from === status) return;
        start(async () => {
          await moveItemAction(id, status, slug);
          router.refresh();
        });
      }}
      className={cn(className, over && "outline outline-2 -outline-offset-2 outline-[#f25812]/60 bg-[#fff1e9]")}
    >
      {children}
    </section>
  );
}
