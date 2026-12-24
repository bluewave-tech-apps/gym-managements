import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/shared/data-table";

interface DemoRow {
  id: string;
  name: string;
  status: string;
}

describe("DataTable responsive mobile card fallback", () => {
  it("renders both accessible desktop table and mobile stacked card representation", () => {
    const columns: ColumnDef<DemoRow>[] = [
      { accessorKey: "name", header: "Member Name" },
      { accessorKey: "status", header: "Status" },
    ];
    const data: DemoRow[] = [{ id: "1", name: "Youssef Kamal", status: "Active" }];

    render(<DataTable columns={columns} data={data} getRowId={(r) => r.id} />);
    expect(screen.getAllByText("Youssef Kamal").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Active").length).toBeGreaterThanOrEqual(2);
  });

  it("supports custom renderMobileCard callback", () => {
    const columns: ColumnDef<DemoRow>[] = [{ accessorKey: "name", header: "Name" }];
    const data: DemoRow[] = [{ id: "1", name: "Nour Ali", status: "Frozen" }];

    render(
      <DataTable
        columns={columns}
        data={data}
        renderMobileCard={(row) => <div data-testid="custom-card">{row.name} — {row.status}</div>}
      />,
    );
    expect(screen.getByTestId("custom-card")).toHaveTextContent("Nour Ali — Frozen");
  });
});
