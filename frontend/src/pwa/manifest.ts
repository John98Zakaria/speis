/** The web app manifest. Chrome offers to install an app whose manifest has these fields. */
export const manifest = {
  id: "/",
  name: "Speis",
  short_name: "Speis",
  description: "Vorräte im Haushalt",
  lang: "de",
  start_url: "/",
  scope: "/",
  display: "standalone" as const,
  theme_color: "#2e6a4c",
  background_color: "#f5f2ea",
  icons: [
    { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
    { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
    {
      src: "maskable-icon-512x512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};
