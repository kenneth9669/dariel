import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VAPESTOCK — Inventory & Financial Manager",
    short_name: "VAPESTOCK",
    description:
      "Personal Vape Inventory, Utang, Fulfillment & Financial Management System",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#020617",
    theme_color: "#0f172a",
    icons: [
      {
        src: "/icon",
        sizes: "192x192",
        type: "image/png",
      },
    ],
  };
}
