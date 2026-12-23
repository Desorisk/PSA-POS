"use client";

import type { ReactNode } from "react";
import { Page } from "./AppShell";
import { Card } from "./ui";

/** Compatibility wrapper for simple module pages. */
export function ModulePage({ title, description, children }: {
  title: string; description: string; children?: ReactNode;
}) {
  return <Page title={title} subtitle={description}>
    <Card className="p-6">{children}</Card>
  </Page>;
}
