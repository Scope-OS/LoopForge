import { expect, test, vi } from "vitest";

interface ErrorBoundaryInstance {
  state: { error: Error | null };
  render(): { props: { className: string } } | string;
}

interface ErrorBoundaryCtor {
  new (props: { children: string }): ErrorBoundaryInstance;
  getDerivedStateFromError(error: Error): { error: Error };
}

interface RenderedTree {
  type: ErrorBoundaryCtor;
}

const render = vi.hoisted(() => vi.fn());
vi.mock("react-dom/client", () => ({
  createRoot: vi.fn(() => ({ render })),
}));
vi.mock("../src/App.jsx", () => ({ default: () => null }));

test("browser entrypoint mounts the application", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  await import("../src/main.jsx");
  expect(render).toHaveBeenCalledOnce();
  const tree = render.mock.calls[0][0] as RenderedTree;
  expect(tree.type.getDerivedStateFromError(new Error("boom")).error.message).toBe("boom");
  const boundary = new tree.type({ children: "content" });
  boundary.state = { error: null };
  expect(boundary.render()).toBe("content");
  boundary.state = { error: new Error("boom") };
  expect((boundary.render() as { props: { className: string } }).props.className).toBe("fatal-error");
});
