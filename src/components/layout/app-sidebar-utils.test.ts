import { describe, expect, it } from "vitest";
import {
  filterNavSections,
  isNavItemActive,
  resolveActiveNavRoute,
  type FilterableNavSection,
} from "@/components/layout/app-sidebar-utils";

describe("isNavItemActive", () => {
  it("matches root strictly", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/members", "/")).toBe(false);
  });

  it("matches exact and nested routes by path boundary", () => {
    expect(isNavItemActive("/members", "/members")).toBe(true);
    expect(isNavItemActive("/members/", "/members")).toBe(true);
    expect(isNavItemActive("/members/123", "/members")).toBe(true);
    expect(isNavItemActive("/membership-plans", "/members")).toBe(false);
  });
});

describe("resolveActiveNavRoute", () => {
  const routes = ["/", "/members", "/members/new", "/members/dashboard", "/scheduling"];

  it("picks the longest matching route so nested items do not double-highlight", () => {
    expect(resolveActiveNavRoute("/members/new", routes)).toBe("/members/new");
    expect(resolveActiveNavRoute("/members/123", routes)).toBe("/members");
    expect(resolveActiveNavRoute("/", routes)).toBe("/");
    expect(resolveActiveNavRoute("/unknown", routes)).toBeNull();
  });
});

describe("filterNavSections", () => {
  const sections: FilterableNavSection[] = [
    {
      key: "overview",
      label: "Overview",
      items: [
        { label: "Dashboard", to: "/" },
        { label: "Sync Center", to: "/sync" },
      ],
    },
    {
      key: "members",
      label: "Members",
      items: [
        { label: "Member Directory", to: "/members" },
        { label: "Register Member", to: "/members/new" },
      ],
    },
  ];

  it("returns all sections for empty or whitespace queries", () => {
    expect(filterNavSections(sections, "")).toBe(sections);
    expect(filterNavSections(sections, "   ")).toBe(sections);
  });

  it("matches item label or route case-insensitively", () => {
    expect(filterNavSections(sections, "register")).toEqual([
      {
        key: "members",
        label: "Members",
        items: [{ label: "Register Member", to: "/members/new" }],
      },
    ]);
    expect(filterNavSections(sections, "/sync")).toEqual([
      {
        key: "overview",
        label: "Overview",
        items: [{ label: "Sync Center", to: "/sync" }],
      },
    ]);
  });

  it("keeps full section when the section label matches", () => {
    expect(filterNavSections(sections, "overview")).toEqual([sections[0]]);
  });

  it("returns empty array when nothing matches", () => {
    expect(filterNavSections(sections, "nonexistent")).toEqual([]);
  });
});
