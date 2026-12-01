import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { WorkspaceView } from "@/components/workspace/WorkspaceView";

export async function generateMetadata({ params }: PageProps<"/[lang]/workspace">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return { title: t.workspace.title, description: t.workspace.intro, robots: { index: false, follow: false } };
}

export default async function Page({ params }: PageProps<"/[lang]/workspace">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return <WorkspaceView />;
}