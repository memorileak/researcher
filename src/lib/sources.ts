import type {Finding} from "../struct/Finding.js";

export function renderSources(findings: Finding[]): string {
  const sections = findings.map(renderFindingSources);
  return ["## Sources", ...sections].join("\n\n");
}

function renderFindingSources(finding: Finding): string {
  const links = (finding.results ?? []).map(
    (r) => `- [${escapeTitle(r.title ?? "")}](${r.url})`,
  );
  const body = links.length > 0 ? links : ["- (no sources)"];
  return [`### ${finding.query}`, ...body].join("\n");
}

function escapeTitle(title: string): string {
  const flat = title.replace(/\s+/g, " ").trim();
  const escaped = flat.replace(/([\[\]\\])/g, "\\$1");
  return escaped === "" ? "(untitled)" : escaped;
}
