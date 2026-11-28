import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

type PlaceholderPageProps = {
  title: string;
  description: string;
  nextStep: string;
  secondaryHref?: string;
  secondaryLabel?: string;
};

export function PlaceholderPage({
  title,
  description,
  nextStep,
  secondaryHref,
  secondaryLabel
}: PlaceholderPageProps) {
  return (
    <main className="min-h-screen bg-muted/30 text-foreground">
      <div className="mx-auto w-full max-w-5xl px-6 py-8">
        <div className="mb-6">
          <Badge variant="outline">Foundation placeholder</Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent>
            <Separator className="mb-5" />
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
              {nextStep}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild variant="tnSecondary">
                <Link href="/">Back to dashboard</Link>
              </Button>
              {secondaryHref && secondaryLabel ? (
                <Button asChild variant="tnTertiary">
                  <Link href={secondaryHref}>{secondaryLabel}</Link>
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
