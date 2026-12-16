import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

describe("PageHeader", () => {
  it("renders title, description and actions", () => {
    render(
      <PageHeader
        title="Members"
        description="Everyone with a membership."
        actions={<Button>New member</Button>}
      />,
    );

    expect(screen.getByRole("heading", { name: "Members" })).toBeInTheDocument();
    expect(screen.getByText("Everyone with a membership.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New member" })).toBeInTheDocument();
  });

  it("omits description when not provided", () => {
    render(<PageHeader title="Settings" />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByText(/Everyone/)).not.toBeInTheDocument();
  });
});
