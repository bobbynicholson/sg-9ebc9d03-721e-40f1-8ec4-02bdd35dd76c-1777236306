import { fireEvent, render, screen } from "@testing-library/react";
import { DriverPageShell } from "@/components/driver/DriverPageShell";
import { WaiterPageShell } from "@/components/waiter/WaiterPageShell";
import { useDriverGPSPing } from "@/hooks/useDriverGPSPing";
import { useDriverNetworkPresence } from "@/hooks/useDriverNetworkPresence";
import { MapPin } from "lucide-react";

let mockAuth: any;
const mockRetry = jest.fn();
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => mockAuth }));
jest.mock("next/router", () => ({ useRouter: () => ({ pathname: "/team-portal/driver/routes" }) }));
jest.mock("@/hooks/useDriverGPSPing", () => ({ useDriverGPSPing: jest.fn(() => ({ activeTrip: null, isTracking: false, currentLocation: null, lastError: null, lastPingAt: null, historyWarning: null, retryLocation: mockRetry })) }));
jest.mock("@/hooks/useDriverNetworkPresence", () => ({ useDriverNetworkPresence: jest.fn() }));
jest.mock("@/components/portal/OperationalPortalPageShell", () => ({ OPERATIONAL_HERO_CHIP: "", OperationalPortalPageShell: ({ children, topContent }: any) => <main>{topContent}{children}</main> }));
jest.mock("@/components/navigation/DriverNav", () => ({ DriverNav: () => null }));
jest.mock("@/components/navigation/WaiterNav", () => ({ WaiterNav: () => null }));
jest.mock("@/components/driver/SittingTrips", () => ({ SittingTrips: () => null }));
beforeEach(() => { mockAuth = { user: { id: "ronan" }, staffPreview: null }; jest.clearAllMocks(); });

test.each([["driver", DriverPageShell], ["waiter", WaiterPageShell]] as const)("%s admin preview never captures this browser's GPS as staff", (_name, Shell) => {
  mockAuth.staffPreview = { userId: "ronan" };
  render(<Shell pageTitle="Portal" heading="Portal" icon={MapPin}><p>Staff page</p></Shell>);
  expect(useDriverGPSPing).toHaveBeenCalledWith(null);
  expect(useDriverNetworkPresence).toHaveBeenCalledWith(null, false);
  expect(screen.getByText(/Staff preview: location comes from/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Enable location" })).toBeNull();
});

test.each([["driver", DriverPageShell], ["waiter", WaiterPageShell]] as const)("%s staff gets a working retry control", (_name, Shell) => {
  render(<Shell pageTitle="Portal" heading="Portal" icon={MapPin}><p>Staff page</p></Shell>);
  expect(useDriverGPSPing).toHaveBeenCalledWith("ronan");
  fireEvent.click(screen.getByRole("button", { name: "Enable location" }));
  expect(mockRetry).toHaveBeenCalledTimes(1);
});
