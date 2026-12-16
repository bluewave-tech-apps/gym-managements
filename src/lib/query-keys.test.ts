import { describe, expect, it } from "vitest";
import { detailKey, entityKey, listKey, summaryKey } from "@/lib/query-keys";

describe("query key factories", () => {
  it("builds hierarchical keys for prefix invalidation", () => {
    expect(entityKey("members")).toEqual(["members"]);
    expect(listKey("members")).toEqual(["members", "list"]);
    expect(listKey("members", { page: 2 })).toEqual(["members", "list", { page: 2 }]);
    expect(detailKey("members", "m-1")).toEqual(["members", "detail", "m-1"]);
    expect(summaryKey("dashboard")).toEqual(["dashboard", "summary"]);
  });
});
