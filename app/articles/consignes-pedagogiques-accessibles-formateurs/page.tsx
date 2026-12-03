import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ArticlePage from "../ArticlePage";
import { articles } from "@/lib/articles";

const article = articles.find(
  ({ slug }) => slug === "consignes-pedagogiques-accessibles-formateurs",
);

export const metadata: Metadata = {
  title: "Formation : 7 astuces pour des consignes pédagogiques accessibles et efficaces",
  description: "Découvrez sept astuces concrètes pour rédiger des consignes pédagogiques claires, accessibles et efficaces, sans diminuer les exigences de vos formations.",
};

export default function ConsignesPedagogiquesAccessiblesPage() {
  if (!article) notFound();
  return <ArticlePage article={article} />;
}
