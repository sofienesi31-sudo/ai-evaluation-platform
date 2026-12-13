import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./ConfirmDialog";
import { Pagination } from "./Pagination";

describe("ConfirmDialog", () => {
  it("renders nothing when closed", () => {
    render(<ConfirmDialog open={false} title="Delete?" confirmLabel="Delete" onConfirm={vi.fn()} onCancel={vi.fn()}>Body</ConfirmDialog>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is an accessible modal that focuses Cancel first", () => {
    render(<ConfirmDialog open title="Delete task?" confirmLabel="Delete" onConfirm={vi.fn()} onCancel={vi.fn()}>Gone forever.</ConfirmDialog>);
    const dialog = screen.getByRole("dialog", { name: "Delete task?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("confirms, cancels and closes on Escape", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="Sure?" confirmLabel="Yes" onConfirm={onConfirm} onCancel={onCancel}>Body</ConfirmDialog>);
    await user.click(screen.getByRole("button", { name: "Yes" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe("Pagination", () => {
  it("shows the visible range and disables impossible moves", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={1} pages={3} total={45} pageSize={20} onPageChange={onPageChange} />);
    expect(screen.getByRole("navigation", { name: "Pagination" })).toHaveTextContent("Showing 1–20 of 45");
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /next/i }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it("clamps the last page range", () => {
    render(<Pagination page={3} pages={3} total={45} pageSize={20} onPageChange={vi.fn()} />);
    expect(screen.getByRole("navigation")).toHaveTextContent("Showing 41–45 of 45");
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
  });

  it("hides itself when there is nothing to page", () => {
    const { container } = render(<Pagination page={1} pages={0} total={0} pageSize={20} onPageChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
