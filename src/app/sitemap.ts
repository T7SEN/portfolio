import type { MetadataRoute } from "next";

import { studies, studyHref } from "@/content";
import { seo } from "@/content/seo";
import { pageAddress, type PageAddress } from "@/lib/page-metadata";

// Every public page: the ones with an entry in src/content/seo.ts, then the
// studies from the content index, so a new one appears by itself
// (REQ-SEO-03). No dates, since none is on record.
export default function sitemap(): MetadataRoute.Sitemap {
  const paths: PageAddress[] = [
    ...(Object.keys(seo) as (keyof typeof seo)[]),
    ...studies.map((study) => studyHref(study.slug)),
  ];
  return paths.map((path) => ({ url: pageAddress(path) }));
}
