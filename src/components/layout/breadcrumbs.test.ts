import { describe, expect, it } from "vitest";
import { breadcrumbsFromPathname, humanizeSegment } from "@/components/layout/breadcrumbs-utils";

describe("humanizeSegment", () => {
  it("title-cases kebab segments", () => {
    expect(humanizeSegment("member-profiles")).toBe("Member Profiles");
    expect(humanizeSegment("settings")).toBe("Settings");
  });
});

describe("breadcrumbsFromPathname", () => {
  it("root is just Home", () => {
    expect(breadcrumbsFromPathname("/")).toEqual([{ label: "Home", to: "/" }]);
  });

  it("builds linked ancestors and a current-page tail", () => {
    const crumbs = breadcrumbsFromPathname("/members/member-profiles");
    expect(crumbs).toEqual([
      { label: "Home", to: "/" },
      { label: "Members", to: "/members" },
      { label: "Member Profiles", to: undefined },
    ]);
  });
});
