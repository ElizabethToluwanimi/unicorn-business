import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BizMind",
    short_name: "BizMind",
    description: "Record what happened. Know how your business is doing.",
    start_url: "/home",
    display: "standalone",
    background_color: "#f4f6f9",
    theme_color: "#12284c",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
