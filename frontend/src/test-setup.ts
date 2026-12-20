import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  // Routes live in the URL; every test starts on the home page.
  window.history.replaceState(null, "", "/");
});
