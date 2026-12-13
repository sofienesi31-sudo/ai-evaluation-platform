import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { criterion } from "@/test/fixtures";

import { ResponseContent, splitFences } from "./ResponseContent";
import { ScoreSelector } from "./RubricPanel";

describe("ScoreSelector", () => {
  const empty = { score: null, na: false, justification: "" };

  it("is a labelled radio group with anchors in the accessible names", () => {
    render(<ScoreSelector criterion={criterion("clarity", { name: "Clarity" })} side="left" cell={empty} invalid={false} onChange={vi.fn()} />);
    const group = screen.getByRole("group", { name: "Clarity score for Response 1" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(within(group).getByRole("radio", { name: "1: Poor" })).toBeInTheDocument();
    expect(within(group).queryByRole("radio", { name: "N/A" })).not.toBeInTheDocument();
  });

  it("reports scores and N/A", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScoreSelector criterion={criterion("facts", { allow_na: true })} side="right" cell={empty} invalid={false} onChange={onChange} />);
    await user.click(screen.getByRole("radio", { name: /^3/ }));
    expect(onChange).toHaveBeenLastCalledWith({ na: false, score: 3 });
    await user.click(screen.getByRole("radio", { name: "N/A" }));
    expect(onChange).toHaveBeenLastCalledWith({ na: true, score: null });
  });

  it("supports arrow-key navigation through the native radio group", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ScoreSelector criterion={criterion("clarity")} side="left" cell={{ ...empty, score: 2 }} invalid={false} onChange={onChange} />);
    screen.getByRole("radio", { name: /^2/ }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith({ na: false, score: 3 });
  });
});

describe("ResponseContent", () => {
  it("splits fenced code from prose", () => {
    expect(splitFences("Intro\n```python\nprint(1)\n```\nOutro")).toEqual([
      { kind: "text", value: "Intro\n" },
      { kind: "code", value: "print(1)", language: "python" },
      { kind: "text", value: "\nOutro" },
    ]);
  });

  it("treats an unclosed fence as code to the end", () => {
    expect(splitFences("```js\nlet x")).toEqual([{ kind: "code", value: "let x", language: "js" }]);
  });

  it("renders untrusted content as text, never HTML", () => {
    const { container } = render(<ResponseContent text={'<img src=x onerror="alert(1)"> hello'} dir="ltr" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent('<img src=x onerror="alert(1)"> hello');
  });

  it("sets the text direction for right-to-left languages", () => {
    const { container } = render(<ResponseContent text="مرحبا" dir="rtl" />);
    expect(container.firstChild).toHaveAttribute("dir", "rtl");
  });
});
