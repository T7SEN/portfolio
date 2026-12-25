import { Fragment } from "react";

import { cx } from "@/components/site/class-names";
import { Label } from "@/components/site/label";
import { TextLink } from "@/components/site/text-link";
import { isMarker } from "@/content/markers";
import { studyPage } from "@/content/pages";
import type { FullStudy, Link } from "@/content/types";

type StudyFactsProps = {
  study: FullStudy;
  className?: string;
};

/** An address as it reads on the page: no scheme and no closing slash. */
function readableAddress(href: string) {
  return href.replace(/^(?:https:\/\/|mailto:)/, "").replace(/\/$/, "");
}

function FactLink({ link }: { link: Link }) {
  // An address not supplied yet stays visible text, never a link to nowhere
  // (REQ-CNT-05).
  if (isMarker(link.href)) {
    return <span className="text-muted">{link.href}</span>;
  }

  // Running text in a box of its own, so the arrow follows the address's last
  // word. The block padding makes the target at least 44 px tall, and the
  // negative margin keeps its words on the same line as the facts beside it.
  // A long address breaks after a slash; only a part too long for its line
  // breaks inside.
  const [first, ...rest] = readableAddress(link.href).split("/");
  return (
    <TextLink
      href={link.href}
      className="-my-3 inline-block py-3 wrap-anywhere"
    >
      {first}
      {rest.map((part, index) => (
        <Fragment key={index}>
          /<wbr />
          {part}
        </Fragment>
      ))}
    </TextLink>
  );
}

// Role, Built with, Live and Code under the summary, as mono labels over
// their values. A study whose repository is not public says its code is on
// request. The row rises into view as one block when it starts below the
// first screen (REQ-MOT-05).
export function StudyFacts({ study, className }: StudyFactsProps) {
  const { facts } = studyPage;
  const rows = [
    { label: facts.role, value: study.roleLine },
    { label: facts.builtWith, value: study.listing.builtWith },
    { label: facts.live, value: <FactLink link={study.links.live} /> },
    {
      label: facts.code,
      value:
        study.links.repo === undefined ? (
          facts.codeOnRequest
        ) : (
          <FactLink link={study.links.repo} />
        ),
    },
  ];

  return (
    <dl
      data-reveal=""
      className={cx(
        "grid max-w-[62.5rem] grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4",
        className,
      )}
    >
      {rows.map((row) => (
        <div key={row.label} className="flex min-w-0 flex-col gap-1.5">
          <Label as="dt" parts={[row.label]} />
          <dd className="text-base wrap-anywhere text-text">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
