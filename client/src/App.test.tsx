import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App routing and Landing page", () => {
  it("renders Landing page headline and primary CTAs", () => {
    window.history.pushState({}, "", "/");
    render(<App />);
    expect(
      screen.getByRole("heading", { name: /Know your exact skill gaps/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create free account/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Explore target roles/i })).toBeInTheDocument();
  });

  it("renders 404 page for unknown routes", () => {
    window.history.pushState({}, "", "/no-such-page");
    render(<App />);
    expect(screen.getByRole("heading", { name: /Page not found/i })).toBeInTheDocument();
  });
});
