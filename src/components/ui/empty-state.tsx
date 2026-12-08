import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function EmptyState({ icon, title, description, actions }: { icon?: ReactNode; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <Card className="border-border bg-card">
      <CardHeader className="items-center text-center">
        {icon}
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      {actions ? <CardContent className="flex justify-center gap-2">{actions}</CardContent> : null}
    </Card>
  );
}
