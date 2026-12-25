import { TextLink } from "@/components/site/text-link";
import { isMarker } from "@/content/markers";
import type { Link as StudyLink } from "@/content/types";

type StudyLinksProps = {
  links: readonly StudyLink[];
};

// The list rises into view as one block below the first screen (REQ-MOT-05).
export function StudyLinks({ links }: StudyLinksProps) {
  return (
    <ul data-reveal="" className="flex flex-wrap gap-x-7">
      {links.map((link) => (
        <li key={link.label}>
          {isMarker(link.href) ? (
            // An address that is not supplied yet stays visible text, never a
            // link to nowhere (REQ-CNT-05).
            <p className="py-2.5">
              {link.label} <span className="text-muted">{link.href}</span>
            </p>
          ) : (
            <TextLink
              href={link.href}
              className="inline-flex min-h-11 items-center font-medium wrap-anywhere"
            >
              {link.label}
            </TextLink>
          )}
        </li>
      ))}
    </ul>
  );
}
