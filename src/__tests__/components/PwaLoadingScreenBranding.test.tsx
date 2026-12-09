import { render, screen } from "@testing-library/react";
import { PwaLoadingScreen } from "@/components/pwa/PwaLoadingScreen";

jest.mock("next/router", () => ({ useRouter: () => ({ asPath: "/auth/login", pathname: "/auth/login" }) }));
jest.mock("@/contexts/authContextCore", () => ({ useAuth: () => ({ company: null }) }));
jest.mock("@/lib/branding/useBranding", () => ({ useBrandingRow: () => null }));

test("the app loading screen shows the complete CateringMS lockup", () => {
  const { container } = render(<PwaLoadingScreen />);
  expect(screen.getByRole("img", { name: "CateringMS. Always in the Loop" })).toBeInTheDocument();
  expect(container.querySelector("[data-cateringms-brand-mark]")).toBeInTheDocument();
  expect(screen.getByText("Always in the Loop")).toBeInTheDocument();
});
