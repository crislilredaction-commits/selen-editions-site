import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ArticlePage from "../ArticlePage";
import { articles } from "@/lib/articles";

type ArticleRouteProps = {
  params: Promise<{ slug: string }>;
};

async function getPublishedArticle(params: ArticleRouteProps["params"]) {
  const { slug } = await params;
  // Only serve the public catalog used by the Gazette index, never draft files.
  const article = articles.find((entry) => entry.slug === slug);
  if (!article) notFound();
  return article;
}

export async function generateMetadata({
  params,
}: ArticleRouteProps): Promise<Metadata> {
  const article = await getPublishedArticle(params);
  return { title: article.title, description: article.excerpt };
}

export default async function GazetteArticlePage({ params }: ArticleRouteProps) {
  const article = await getPublishedArticle(params);
  return <ArticlePage article={article} />;
}
