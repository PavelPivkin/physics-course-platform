/** Темы, у которых конспект лежит в `src/content/learn/<slug>.mdx` и открывается отдельной страницей. */
export const mdxLearnSlugs = [
  "math-foundations",
  "si-units",
  "physics-basics",
  "motion",
  "forces",
  "thermal-processes",
  "phase-transitions-humidity-boiling",
  "friction",
  "electric-circuit",
  "light-and-lenses",
  "momentum",
] as const;

export type MdxLearnSlug = (typeof mdxLearnSlugs)[number];

const mdxLearnSlugSet = new Set<string>(mdxLearnSlugs);

export const isMdxLearnSlug = (slug: string): slug is MdxLearnSlug => mdxLearnSlugSet.has(slug);
