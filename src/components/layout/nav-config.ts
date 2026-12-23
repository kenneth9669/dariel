import type { ComponentType } from "react";
import {
  ActivityIcon,
  AnalyticsIcon,
  DashboardIcon,
  FulfillmentIcon,
  type IconProps,
  InventoryIcon,
  PeopleIcon,
  ProductsIcon,
  PurchasesIcon,
  SettingsIcon,
  TransactionsIcon,
} from "@/components/ui/icons";

export interface NavItem {
  label: string;
  shortLabel?: string;
  href: string;
  icon: ComponentType<IconProps>;
  isReady: boolean;
  milestoneTag?: string;
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  {
    label: "Overview",
    shortLabel: "Overview",
    href: "/",
    icon: DashboardIcon,
    isReady: true,
  },
  {
    label: "Sales",
    shortLabel: "Sales",
    href: "/sales",
    icon: TransactionsIcon,
    isReady: true,
  },
  {
    label: "Customers & Utang",
    shortLabel: "Utang",
    href: "/customers",
    icon: PeopleIcon,
    isReady: true,
  },
  {
    label: "Delivery & Pickup",
    shortLabel: "Fulfill",
    href: "/fulfillment",
    icon: FulfillmentIcon,
    isReady: true,
  },
  {
    label: "Purchases",
    shortLabel: "Purchases",
    href: "/purchases",
    icon: PurchasesIcon,
    isReady: true,
  },
  {
    label: "Products",
    shortLabel: "Products",
    href: "/products",
    icon: ProductsIcon,
    isReady: true,
  },
  {
    label: "Inventory",
    shortLabel: "Inventory",
    href: "/inventory",
    icon: InventoryIcon,
    isReady: true,
  },
  {
    label: "Reports & Analytics",
    shortLabel: "Reports",
    href: "/analytics",
    icon: AnalyticsIcon,
    isReady: true,
  },
  {
    label: "Settings & Security",
    shortLabel: "Settings",
    href: "/settings",
    icon: SettingsIcon,
    isReady: true,
  },
];

// Top 4 daily operational routes for the 5-slot mobile bottom bar (+ "More" drawer)
export const MOBILE_BAR_NAV_ITEMS: NavItem[] = [
  PRIMARY_NAV_ITEMS[0]!, // Overview
  PRIMARY_NAV_ITEMS[1]!, // Sales
  PRIMARY_NAV_ITEMS[2]!, // Customers & Utang
  PRIMARY_NAV_ITEMS[6]!, // Inventory
];

export const PLANNED_MODULE_ITEMS: NavItem[] = [
  {
    label: "Activity History",
    href: "/activity",
    icon: ActivityIcon,
    isReady: false,
    milestoneTag: "M6",
  },
];
